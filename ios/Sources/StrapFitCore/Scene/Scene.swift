// Port of src/render/scene.ts: the fitting scene (mannequin + guitar + strap) as geometry and a ScenePlan.
// Units are cm (same as mannequin).
import Foundation

public enum Framing: String, Sendable {
    /// Whole body and whole guitar.
    case full
    /// Head to thighs (narrow views). The guitar neck tip is cut off.
    case upper
}

/// The guitar's metadata plus its cutout pixels. Create once per guitar and reuse (it caches pin snapping).
public final class SceneGuitar: @unchecked Sendable {
    public let guitar: Guitar
    public let cutout: PixelBuffer
    private let widthAt: [Float]
    private let lock = NSLock()
    private var snapped: [String: Pt] = [:]

    public init(guitar: Guitar, cutout: PixelBuffer) {
        self.guitar = guitar
        self.cutout = cutout
        // Cross-section width along the long axis. Thin neck/headstock sections have no pins, so snapping avoids them.
        let ax = guitar.axis
        var widths = [Float](repeating: 0, count: Int(ax.lengthPx.rounded(.up)) + 2)
        for y in stride(from: 0, to: cutout.height, by: 2) {
            for x in stride(from: 0, to: cutout.width, by: 2) where cutout.alpha(x, y) > 200 {
                let i = Int(jsRound((Double(x) - ax.center.x) * ax.dir.x + (Double(y) - ax.center.y) * ax.dir.y - ax.minP))
                if i >= 0 && i < widths.count { widths[i] += 4 }
            }
        }
        widthAt = widths
    }

    func solid(_ x: Int, _ y: Int) -> Bool { cutout.inBounds(x, y) && cutout.alpha(x, y) > 200 }

    private func thick(_ x: Double, _ y: Double) -> Bool {
        let ax = guitar.axis
        let i = Int(jsRound((x - ax.center.x) * ax.dir.x + (y - ax.center.y) * ax.dir.y - ax.minP))
        var sum: Float = 0
        var n: Float = 0
        for k in (i - 4)...(i + 4) where k >= 0 && k < widthAt.count {
            sum += widthAt[k]
            n += 1
        }
        return n > 0 && Double(sum / n) > ax.lengthPx * 0.12
    }

    /// If the pin was tapped just outside the guitar, move it to just inside the nearest edge (cutout coordinates).
    public func snapInside(_ p: Pt) -> Pt {
        let key = String(format: "%.1f,%.1f", p.x, p.y)
        lock.lock()
        if let hit = snapped[key] {
            lock.unlock()
            return hit
        }
        lock.unlock()
        let L = guitar.axis.lengthPx
        var out = p
        let px = Int(jsRound(p.x)), py = Int(jsRound(p.y))
        if !solid(px, py) {
            let R = Int(jsRound(L * 0.05))
            var best: Pt?
            var bd = Double.infinity
            if R >= 0 {
                for y in (py - R)...(py + R) {
                    for x in (px - R)...(px + R) {
                        let d = Double((x - px) * (x - px) + (y - py) * (y - py))
                        if d < bd && d <= Double(R * R) && solid(x, y) && thick(Double(x), Double(y)) {
                            bd = d
                            best = Pt(Double(x), Double(y))
                        }
                    }
                }
            }
            if let best {
                let dir = norm(sub(best, p))
                let inset = max(2, L * 0.006)
                let q = add(best, mul(dir, inset))
                out = solid(Int(jsRound(q.x)), Int(jsRound(q.y))) ? q : best
            }
        }
        lock.lock()
        snapped[key] = out
        lock.unlock()
        return out
    }

    /// Is the scene point opaque guitar? `sim` maps cutout -> scene.
    func inside(_ sim: Similarity, _ p: Pt) -> Bool {
        let dx = p.x - sim.tx, dy = p.y - sim.ty
        let cs = cos(-sim.angle) / sim.scale, sn = sin(-sim.angle) / sim.scale
        let x = Int(jsRound(cs * dx - sn * dy)), y = Int(jsRound(sn * dx + cs * dy))
        return cutout.inBounds(x, y) && cutout.alpha(x, y) > 128
    }
}

public struct SceneOptions: Sendable {
    public var guitar: SceneGuitar?
    public var strap: Strap?
    /// Straightened strap image for `strap` (long side horizontal).
    public var strapTexture: PixelBuffer?
    /// Overall strap length (cm). nil = default height.
    public var strapLengthCm: Double?
    public var gender: Gender
    public var heightCm: Double
    public var leftHanded: Bool
    public var outfit: Outfit?
    public var framing: Framing
    /// true: use the bundled photo mannequin (`.photoBody`). false: vector mannequin.
    public var usePhotoBody: Bool

    public init(guitar: SceneGuitar? = nil, strap: Strap? = nil, strapTexture: PixelBuffer? = nil, strapLengthCm: Double? = nil,
                gender: Gender = .male, heightCm: Double = 174, leftHanded: Bool = false, outfit: Outfit? = nil,
                framing: Framing = .full, usePhotoBody: Bool = true) {
        self.guitar = guitar
        self.strap = strap
        self.strapTexture = strapTexture
        self.strapLengthCm = strapLengthCm
        self.gender = gender
        self.heightCm = heightCm
        self.leftHanded = leftHanded
        self.outfit = outfit
        self.framing = framing
        self.usePhotoBody = usePhotoBody
    }

    var side: Int { leftHanded ? -1 : 1 }
}

/// Angle the neck rises when worn.
public let NECK_ANGLE_DEG = 24.0
public let DEFAULT_WIDTH_CM = 5.0
/// Range the length slider moves the guitar (from the default position, down is +).
public let DROP_RANGE = (min: -20.0, max: 35.0)
/// Near the pin the leather tab narrows and the band would stick out, so the band starts this far from the pin (cm).
public let TAB_COVER_CM = 4.6

public struct Placement: Sendable {
    public var sim: Similarity
    public var headDir: Pt
    public var pinBottom: Pt
    public var pinTop: Pt
    public var alongAxis: @Sendable (Double) -> Pt
}

/// Hangs the guitar on the mannequin without flipping the photo. drop: lower than the default position (cm).
public func placeGuitar(_ g: SceneGuitar, _ body: Body, side: Int, drop: Double = 0) -> Placement {
    let guitar = g.guitar
    let axis = guitar.axis
    var dir = axis.dir
    var minP = axis.minP, maxP = axis.maxP
    if dot(sub(guitar.pinBottom, axis.center), dir) > 0 {
        dir = mul(dir, -1)
        (minP, maxP) = (-maxP, -minP)
    }
    let scale = guitar.lengthCm / axis.lengthPx
    let a = NECK_ANGLE_DEG * Double.pi / 180
    let target = Pt(Double(side) * cos(a), -sin(a))
    let angle = atan2(target.y, target.x) - atan2(dir.y, dir.x)
    let (center, fdir, fmin, fmax) = (axis.center, dir, minP, maxP)
    @Sendable func localAt(_ t: Double) -> Pt { add(center, mul(fdir, fmin + (fmax - fmin) * t)) }
    let base = Similarity(scale: scale, angle: angle, tx: 0, ty: 0)
    let bodyRef = applySim(base, localAt(0.24))
    let want = Pt(-Double(side) * 0.03 * body.H, body.y(0.555) + drop)
    let sim = Similarity(scale: scale, angle: angle, tx: want.x - bodyRef.x, ty: want.y - bodyRef.y)
    // Even when worn left-handed the pin stays where the user put it
    let pinTop = applySim(sim, guitar.mount == .pins ? g.snapInside(guitar.pinTop) : guitar.pinTop)
    return Placement(sim: sim, headDir: target, pinBottom: applySim(sim, g.snapInside(guitar.pinBottom)), pinTop: pinTop,
                     alongAxis: { applySim(sim, localAt($0)) })
}

struct Rig {
    var body: Body
    var side: Int
    var lm: Landmarks
    var pl: Placement
    var back: [Pt]
    var front: [Pt]
    var headStrapStart: Pt?
    var total: Double
}

func rig(_ opts: SceneOptions, _ g: SceneGuitar, _ drop: Double) -> Rig {
    let body = makeBody(opts.gender, heightCm: opts.heightCm)
    let side = opts.side
    let sd = Double(side)
    let lm = landmarks(body, side: side)
    let pl = placeGuitar(g, body, side: side, drop: drop)

    let pB = pl.pinBottom
    let S = lm.shoulderStrap
    // The photo mannequin is cut at the shoulder line, so draw a little longer
    let over = opts.usePhotoBody ? Pt(S.x - sd * 0.4, S.y - 4) : Pt(S.x + sd * 0.6, S.y - 0.9)
    var front: [Pt]
    var headStrapStart: Pt?
    if g.guitar.mount == .headstock {
        let tie = pl.pinTop
        let start = add(sub(tie, mul(pl.headDir, 5)), Pt(0, 3.2))
        headStrapStart = start
        let sag = add(lerp(start, S, 0.45), Pt(0, 2.5))
        front = quadPoints(start, sag, S, steps: 32) + [over]
    } else {
        let pT = pl.pinTop
        let mid = lerp(pT, S, 0.5)
        front = quadPoints(pT, Pt(mid.x - sd * 1.5, mid.y + 1), S) + [over]
    }
    // Lower pin -> across the back to the opposite shoulder. Drawn before the torso so the body side hides it.
    let T = lerp(pB, S, 0.62)
    let back = quadPoints(pB, add(lerp(pB, T, 0.5), Pt(-sd * 1, 1)), T)
    let hiddenLen = hypot(S.x - T.x, S.y - T.y) * 1.1 + 8
    let total = polylineLength(back) + hiddenLen + polylineLength(front)
    return Rig(body: body, side: side, lm: lm, pl: pl, back: back, front: front, headStrapStart: headStrapStart, total: total)
}

public struct StrapLengthRange: Hashable, Sendable {
    public var min: Double
    public var max: Double
    public var def: Double
}

/// Strap length slider range and default.
public func strapLengthRange(_ opts: SceneOptions) -> StrapLengthRange? {
    guard let g = opts.guitar else { return nil }
    func at(_ d: Double) -> Double { rig(opts, g, d).total }
    return StrapLengthRange(min: at(DROP_RANGE.min).rounded(.up), max: at(DROP_RANGE.max).rounded(.down), def: jsRound(at(0)))
}

/// Finds the guitar height that gives the wanted strap length.
func solveDrop(_ opts: SceneOptions, _ g: SceneGuitar) -> Double {
    guard let L = opts.strapLengthCm, L != 0 else { return 0 }
    var lo = DROP_RANGE.min, hi = DROP_RANGE.max
    for _ in 0..<22 {
        let mid = (lo + hi) / 2
        if rig(opts, g, mid).total < L { lo = mid } else { hi = mid }
    }
    return (lo + hi) / 2
}

/// Cuts `dist` off the start of the path (measured from pts[0]).
func trimStart(_ pts: [Pt], _ s: [Double], _ dist: Double) -> (pts: [Pt], s: [Double]) {
    var acc = 0.0
    if pts.count < 2 { return ([], []) }
    for i in 1..<pts.count {
        let seg = hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
        if acc + seg >= dist {
            let t = seg > 0 ? (dist - acc) / seg : 0
            return ([lerp(pts[i - 1], pts[i], t)] + Array(pts[i...]), [s[i - 1] + (s[i] - s[i - 1]) * t] + Array(s[i...]))
        }
        acc += seg
    }
    return ([], [])
}

public struct Camera: Hashable, Sendable {
    public var scale: Double
    public var ox: Double
    public var oy: Double
}

/// Camera that fits the whole scene (based on the default position so the view does not jump when the length changes).
public func fitCamera(_ opts: SceneOptions, width w: Double, height h: Double, pad: Double = 0.04) -> Camera {
    let body = makeBody(opts.gender, heightCm: opts.heightCm)
    let side = opts.side
    if opts.framing == .upper {
        var half = 0.15 * body.H
        if let g = opts.guitar {
            let pl = placeGuitar(g, body, side: side)
            half = max(half, abs(pl.pinBottom.x) + 4)
        }
        half *= 1 + pad
        let top = body.y(1.005), bottom = body.y(0.38)
        let scale = min(w / (2 * half), h / ((bottom - top) * (1 + pad)))
        return Camera(scale: scale, ox: w / 2, oy: h / 2 - (top + bottom) / 2 * scale)
    }
    // Keep screen scale when height changes: fit the tallest height and pin the feet
    var minX = 0.0, maxX = 0.0, minY = 0.0
    let maxY = 1.0
    for hcm in [HEIGHT_RANGE.min, HEIGHT_RANGE.max, opts.heightCm] {
        let b = makeBody(opts.gender, heightCm: hcm)
        minX = min(minX, -0.2 * b.H)
        maxX = max(maxX, 0.2 * b.H)
        minY = min(minY, b.y(1.01))
        if let g = opts.guitar {
            let pl = placeGuitar(g, b, side: side)
            let cw = Double(g.cutout.width), ch = Double(g.cutout.height)
            for c in [Pt(0, 0), Pt(cw, 0), Pt(0, ch), Pt(cw, ch)] {
                let p = applySim(pl.sim, c)
                minX = min(minX, p.x)
                maxX = max(maxX, p.x)
            }
        }
    }
    let half = max(-minX, maxX) * (1 + pad)
    let sw = w / (2 * half)
    let sh = h / ((maxY - minY) * (1 + pad * 2))
    let scale = min(sw, sh)
    return Camera(scale: scale, ox: w / 2, oy: h / 2 - (minY + maxY) / 2 * scale)
}

// MARK: strap end (leather tab + pin)

/// Outline of the leather tab at the strap end. (inset shrinks it for the stitching line)
func tabPath(at: Pt, d: Pt, n: Pt, hw: Double, rt: Double, len: Double) -> Path {
    func P(_ along: Double, _ across: Double) -> Pt { add(add(at, mul(d, along)), mul(n, across)) }
    let k = 0.55
    let taper = min(len * 0.6, rt + 2.2)
    var p = Path()
    p.move(P(len, hw))
    p.line(P(taper, hw))
    p.cubic(P(taper * 0.45, hw), P(rt * 0.6, rt), P(0, rt))
    p.cubic(P(-rt * k, rt), P(-rt, rt * k), P(-rt, 0))
    p.cubic(P(-rt, -rt * k), P(-rt * k, -rt), P(0, -rt))
    p.cubic(P(rt * 0.6, -rt), P(taper * 0.45, -hw), P(taper, -hw))
    p.line(P(len, -hw))
    p.close()
    return p
}

/// Black leather tab and pin. capOnly: only around the pin (the rest is hidden behind the guitar).
func strapEndCommands(at: Pt, toward: Pt, width: Double, worldPerPx: Double, capOnly: Bool = false) -> [DrawCommand] {
    let d = norm(sub(toward, at))
    let n = perp(d)
    let hw = width * 0.5 + 0.12
    let rt = min(1.75, width * 0.36)
    let length = 6.2
    let a = add(at, mul(n, hw)), b = sub(at, mul(n, hw))
    let grad = Paint.linear(from: a, to: b, stops: [
        GradientStop(0, Color(hex: "#2f2d2b")!), GradientStop(0.45, Color(hex: "#1c1b1a")!), GradientStop(1, Color(hex: "#121111")!),
    ])
    let outline = tabPath(at: at, d: d, n: n, hw: hw, rt: rt, len: length)
    var cmds: [DrawCommand] = []
    cmds.append(.fill(outline, grad, shadow: capOnly ? nil : Shadow(color: Color(0, 0, 0, 0.35), blur: 0.7, offset: Pt(0, 0.3))))
    cmds.append(.stroke(outline, .color(Color(255, 255, 255, 0.13)), StrokeStyle(width: max(0.1, worldPerPx))))
    // stitching
    cmds.append(.stroke(tabPath(at: at, d: d, n: n, hw: hw - 0.42, rt: rt - 0.42, len: length - 0.45),
                        .color(Color(214, 206, 192, 0.6)), StrokeStyle(width: 0.11, dash: [0.34, 0.28])))
    // slit from the pin hole
    cmds.append(.stroke(.polyline([at, add(at, mul(d, 1.5))]), .color(Color(0, 0, 0, 0.85)), StrokeStyle(width: 0.16, cap: .round)))
    // pin
    let pin = Paint.radial(c0: Pt(at.x - 0.2, at.y - 0.25), r0: 0.05, c1: at, r1: 0.75, stops: [
        GradientStop(0, Color(hex: "#f4f1ea")!), GradientStop(0.6, Color(hex: "#b9b4ab")!), GradientStop(1, Color(hex: "#77726b")!),
    ])
    let pinPath = Path.circle(center: at, r: 0.72)
    cmds.append(.fill(pinPath, pin))
    cmds.append(.stroke(pinPath, .color(Color(0, 0, 0, 0.5)), StrokeStyle(width: 0.08)))
    cmds.append(.fill(.circle(center: at, r: 0.26), .color(Color(hex: "#6f6a63")!)))
    return capOnly ? [.clip(.circle(center: at, r: rt + 0.05), cmds)] : cmds
}

/// Lace that ties the strap to the headstock.
func headLaceCommands(at: Pt, headDir: Pt, strapStart: Pt) -> [DrawCommand] {
    let n = perp(headDir)
    let col = Paint.color(Color(hex: "#ece6da")!)
    let style = StrokeStyle(width: 0.45, cap: .round)
    var out: [DrawCommand] = [
        .stroke(.ellipse(center: at, rx: 0.9, ry: 2.6, rotation: atan2(n.y, n.x) - Double.pi / 2), col, style),
    ]
    let bottom = add(at, mul(n, 2.2 * (n.y > 0 ? 1 : -1)))
    for off in [-0.6, 0.6] {
        out.append(.stroke(.polyline([Pt(bottom.x + off * headDir.x, bottom.y + off * headDir.y), Pt(strapStart.x + off, strapStart.y)]), col, style))
    }
    return out
}

/// Does the tab from the pin toward the strap mostly pass over the guitar body? Then it is really hidden behind it.
func tabBehindGuitar(_ g: SceneGuitar, _ sim: Similarity, at: Pt, toward: Pt) -> Bool {
    let d = norm(sub(toward, at))
    var n = 0, inside = 0
    var t = 2.0
    while t <= 6.2 + 1e-9 {
        n += 1
        if g.inside(sim, add(at, mul(d, t))) { inside += 1 }
        t += 0.4
    }
    return Double(inside) / Double(n) > 0.35
}

// MARK: plan

private func bodyCommands(_ body: Body, _ opts: SceneOptions) -> [DrawCommand] {
    if opts.usePhotoBody { return [.photoBody(photoBodyPlacement(body, outfit: opts.outfit))] }
    var out = torsoCommands(body)
    if let o = opts.outfit { out += shirtBodyCommands(body, o) }
    return out
}

private func armsDressedCommands(_ body: Body, _ opts: SceneOptions) -> [DrawCommand] {
    if opts.usePhotoBody { return [] } // already part of the body image
    var out = armsCommands(body)
    if let o = opts.outfit { out += sleeveCommands(body, o) }
    return out
}

/// Builds the draw commands for the whole scene. worldPerPx = 1 / camera.scale (keeps hairlines visible).
public func makeScenePlan(_ opts: SceneOptions, worldPerPx: Double) -> ScenePlan {
    guard let g = opts.guitar else {
        let body = makeBody(opts.gender, heightCm: opts.heightCm)
        return ScenePlan(commands: bodyCommands(body, opts) + armsDressedCommands(body, opts), strip: nil, strapTotalCm: nil)
    }

    let r = rig(opts, g, solveDrop(opts, g))
    let strap = opts.strap
    let W = strap?.widthCm ?? DEFAULT_WIDTH_CM
    let L = r.total
    var strip: Strip?
    if let strap, let tex = opts.strapTexture { strip = buildStrip(strap: strap, texture: tex, totalCm: L, ambient: g.guitar.ambient) }

    let sB = cumulative(r.back)
    let sF = cumulative(r.front, start: L, dir: -1)
    func band(_ pts: [Pt], _ s: [Double]) -> [DrawCommand] {
        if let strip { return texturedBandCommands(pts: pts, s: s, width: W, strip: strip, worldPerPx: worldPerPx) }
        return solidBandCommands(pts: pts, width: W)
    }

    var cmds: [DrawCommand] = []
    // 1. lower pin -> behind the back (the torso drawn after hides it at the side line)
    let backCut = trimStart(r.back, sB, TAB_COVER_CM)
    cmds += band(backCut.pts, backCut.s)
    // 2. torso and head, 3. arms
    cmds += bodyCommands(r.body, opts)
    cmds += armsDressedCommands(r.body, opts)
    // 4. upper pin (or headstock) -> over the chest -> over the shoulder
    let isHead = g.guitar.mount == .headstock
    let frontCut = isHead ? (pts: r.front, s: sF) : trimStart(r.front, sF, TAB_COVER_CM)
    if g.guitar.mount == .pins && opts.usePhotoBody {
        let sd = Double(r.side)
        let line = shoulderLine(r.body, side: r.side)
        var clip = Path()
        clip.move(Pt(-sd * 1000, line[0].y))
        for p in line { clip.line(p) }
        clip.line(Pt(sd * 1000, line[line.count - 1].y))
        clip.line(Pt(sd * 1000, 1000))
        clip.line(Pt(-sd * 1000, 1000))
        clip.close()
        cmds.append(.clip(clip, band(frontCut.pts, frontCut.s)))
    } else {
        cmds += band(frontCut.pts, frontCut.s)
    }
    // 5. lower leather tab (goes behind the guitar, so before it)
    let backToward = backCut.pts.first ?? r.lm.shoulderStrap
    cmds += strapEndCommands(at: r.pl.pinBottom, toward: backToward, width: W, worldPerPx: worldPerPx)
    let topToward = frontCut.pts.first ?? r.lm.shoulderStrap
    let topBehind = g.guitar.mount == .pins && tabBehindGuitar(g, r.pl.sim, at: r.pl.pinTop, toward: topToward)
    if topBehind { cmds += strapEndCommands(at: r.pl.pinTop, toward: topToward, width: W, worldPerPx: worldPerPx) }

    // 6. guitar
    cmds.append(.guitar(r.pl.sim, Shadow(color: Color(0, 0, 0, 0.28), blur: 1.4, offset: Pt(0, 0.5))))

    // 7. strap ends in front of the guitar
    cmds += strapEndCommands(at: r.pl.pinBottom, toward: backToward, width: W, worldPerPx: worldPerPx, capOnly: true)
    if isHead, let start = r.headStrapStart {
        cmds += headLaceCommands(at: r.pl.pinTop, headDir: r.pl.headDir, strapStart: start)
    } else if !topBehind {
        cmds += strapEndCommands(at: r.pl.pinTop, toward: topToward, width: W, worldPerPx: worldPerPx)
    }
    return ScenePlan(commands: cmds, strip: strip, strapTotalCm: L)
}

// Port of src/strap/segment.ts:
// - findStraightPart: from one tap, measure width/direction and suggest a straight stretch of strap
// - tracePath: snap a finger-drawn line to the strap center and measure width
import Foundation

let segmentAnalysisPx = 1000

/// Foreground (non-background) mask of a capture at analysis resolution.
final class StrapMask {
    let k: Double
    let w: Int
    let h: Int
    let bg: [UInt8]
    let data: [UInt8]

    init(source: PixelBuffer, T: Double) {
        let a = analysisData(source, maxPx: segmentAnalysisPx)
        k = a.k
        w = a.w
        h = a.h
        data = a.data
        bg = backgroundMask(data: a.data, w: a.w, h: a.h, box: nil, T: T)
    }

    func fg(_ p: Pt) -> Bool {
        let x = Int(jsRound(p.x)), y = Int(jsRound(p.y))
        return x >= 0 && y >= 0 && x < w && y < h && bg[y * w + x] == 0
    }

    func rgb(_ p: Pt) -> [Double] {
        let x = max(0, min(w - 1, Int(jsRound(p.x)))), y = max(0, min(h - 1, Int(jsRound(p.y))))
        let i = (y * w + x) * 4
        return [Double(data[i]), Double(data[i + 1]), Double(data[i + 2])]
    }

    /// Distance from p along u until background is hit.
    func run(_ p: Pt, _ u: Pt, _ max: Double) -> Double {
        let step = 0.5
        var t = step
        while t < max {
            if !fg(Pt(p.x + u.x * t, p.y + u.y * t)) { return t - step / 2 }
            t += step
        }
        return max
    }

    func nearestFg(_ p: Pt, _ r: Int) -> Pt? {
        if fg(p) { return p }
        var best: Pt?
        var bd = Double.infinity
        for dy in -r...r {
            for dx in -r...r {
                let q = Pt(p.x + Double(dx), p.y + Double(dy))
                let d = Double(dx * dx + dy * dy)
                if d < bd && fg(q) {
                    bd = d
                    best = q
                }
            }
        }
        return best
    }
}

/// Analyzes one capture. Reuse the same instance for several taps so the background mask is computed once per threshold.
public final class StrapAnalyzer {
    private let source: PixelBuffer
    private var masks: [Double: StrapMask] = [:]

    public init(source: PixelBuffer) { self.source = source }

    func mask(_ T: Double = 34) -> StrapMask {
        if let m = masks[T] { return m }
        let m = StrapMask(source: source, T: T)
        masks[T] = m
        return m
    }

    /// Finds a straight stretch of strap at the tapped point and returns its corners (source coordinates), or nil.
    public func findStraightPart(tap: Pt) -> [Pt]? {
        // Straps close to the background color need a stricter split, so try again with a smaller threshold
        for T in [34.0, 16.0] {
            let m = mask(T)
            guard let p0 = m.nearestFg(mul(tap, m.k), 14) else { continue }
            var best: (quad: [Pt], length: Double)?
            for r in [0.0, 6, 12] {
                let count = r > 0 ? 8 : 1
                for i in 0..<count {
                    let a = Double(i) * Double.pi / 4
                    let p = Pt(p0.x + cos(a) * r, p0.y + sin(a) * r)
                    if !m.fg(p) { continue }
                    if let res = straightPart(m, p), best == nil || res.length > best!.length { best = res }
                }
            }
            if let best { return orderQuad(best.quad.map { mul($0, 1 / m.k) }) }
        }
        return nil
    }

    /// Finger-drawn line -> strap center line and width (source coordinates).
    public func tracePath(raw: [Pt]) -> TracedPath? {
        let m = mask()
        let SP = 2.0
        var pts = smoothPts(resample(raw.map { mul($0, m.k) }, SP), 4)
        if pts.count < 6 { return nil }
        let maxLen = Double(max(m.w, m.h)) * 0.4

        var ns = normals(pts)
        let meas: [(a: Double, b: Double)?] = pts.enumerated().map { i, p in
            if !m.fg(p) { return nil }
            return (m.run(p, ns[i], maxLen), m.run(p, mul(ns[i], -1), maxLen))
        }
        let widths = meas.compactMap { $0.map { $0.a + $0.b } }.sorted()
        if widths.count < 4 { return nil }
        let W = widths[widths.count / 2]
        if W < 4 { return nil }

        let ok = meas.map { x in x != nil && abs(x!.a + x!.b - W) < W * 0.3 }
        guard let first = ok.firstIndex(of: true), let last = ok.lastIndex(of: true), last - first >= 3 else { return nil }
        pts = Array(pts[first...last])
        ns = Array(ns[first...last])
        let okIn = Array(ok[first...last])
        let measIn = Array(meas[first...last])

        // Move by how far the finger drifted to one side (use neighbours where unmeasured)
        var offs: [Double] = measIn.enumerated().map { i, x in okIn[i] && x != nil ? (x!.a - x!.b) / 2 : .nan }
        for i in 0..<offs.count where offs[i].isNaN {
            var l = i - 1, r = i + 1
            while l >= 0 && offs[l].isNaN { l -= 1 }
            while r < offs.count && offs[r].isNaN { r += 1 }
            offs[i] = l >= 0 && r < offs.count ? (offs[l] + offs[r]) / 2 : l >= 0 ? offs[l] : r < offs.count ? offs[r] : 0
        }
        offs = smoothNums(offs, max(2, Int(jsRound(W / SP / 2))))
        let moved = pts.enumerated().map { i, p in add(p, mul(ns[i], offs[i])) }
        let centered = smoothPts(resample(moved, SP), 3)
        if centered.count < 3 { return nil }
        return TracedPath(pts: centered.map { mul($0, 1 / m.k) }, width: (W * 0.94) / m.k)
    }
}

public func findStraightPart(_ source: PixelBuffer, tap: Pt) -> [Pt]? { StrapAnalyzer(source: source).findStraightPart(tap: tap) }
public func tracePath(_ source: PixelBuffer, raw: [Pt]) -> TracedPath? { StrapAnalyzer(source: source).tracePath(raw: raw) }

private func dirOf(_ deg: Double) -> Pt { Pt(cos(deg * Double.pi / 180), sin(deg * Double.pi / 180)) }

/// Least squares line y = a + b x.
private func fitLine(_ xs: [Double], _ ys: [Double]) -> (Double) -> Double {
    let n = Double(xs.count)
    let mx = xs.reduce(0, +) / n, my = ys.reduce(0, +) / n
    var sxx = 0.0, sxy = 0.0
    for i in 0..<xs.count {
        sxx += (xs[i] - mx) * (xs[i] - mx)
        sxy += (xs[i] - mx) * (ys[i] - my)
    }
    let b = sxx > 1e-9 ? sxy / sxx : 0
    return { x in my + b * (x - mx) }
}

private func straightPart(_ m: StrapMask, _ p0: Pt) -> (quad: [Pt], length: Double)? {
    let maxD = Double(max(m.w, m.h))

    // 1) width direction: the angle with the shortest chord
    func chord(_ p: Pt, _ deg: Double) -> (a: Double, b: Double, c: Double) {
        let u = dirOf(deg)
        let a = m.run(p, u, maxD), b = m.run(p, mul(u, -1), maxD)
        return (a, b, a + b)
    }
    var best = (deg: 0.0, a: 0.0, b: 0.0, c: Double.infinity)
    var deg = 0.0
    while deg < 180 {
        let r = chord(p0, deg)
        if r.c < best.c { best = (deg, r.a, r.b, r.c) }
        deg += 3
    }
    var center = add(p0, mul(dirOf(best.deg), (best.a - best.b) / 2))
    let coarse = best.deg
    best.c = Double.infinity
    deg = coarse - 4
    while deg <= coarse + 4 {
        let r = chord(center, deg)
        if r.c < best.c { best = (deg, r.a, r.b, r.c) }
        deg += 0.5
    }
    let W = best.c
    if W < 5 || W > maxD * 0.6 { return nil }
    let uw = dirOf(best.deg)
    center = add(center, mul(uw, (best.a - best.b) / 2))
    let d = perp(uw)

    func rowColor(_ q: Pt, _ hi: Double, _ lo: Double) -> [Double] {
        var c = [0.0, 0, 0]
        let n = 9
        for j in 0..<n {
            let e = lo + (hi - lo) * (Double(j) + 0.5) / Double(n)
            let v = m.rgb(add(q, mul(uw, e)))
            for ch in 0..<3 { c[ch] += v[ch] / Double(n) }
        }
        return c
    }
    func cdist(_ a: [Double], _ b: [Double]) -> Double { hypot(hypot(a[0] - b[0], a[1] - b[1]), a[2] - b[2]) }

    // 2) walk both ways along the length measuring width and center
    let step = max(1, W * 0.08)
    let tolW = W * 0.12 + 1.5
    var samples: [(s: Double, hi: Double, lo: Double)] = [(0, W / 2, -W / 2)]
    for sign in [1.0, -1.0] {
        var o = 0.0
        var bad = 0
        var rows = [rowColor(center, W / 2, -W / 2)]
        var recent = rows[0]
        var s = sign * step
        while abs(s) < maxD {
            defer { s += sign * step }
            let q = add(add(center, mul(d, s)), mul(uw, o))
            if !m.fg(q) { break }
            let a = m.run(q, uw, W * 2), b = m.run(q, mul(uw, -1), W * 2)
            let no = o + (a - b) / 2
            if abs(a + b - W) > tolW || abs(no) > W * 0.1 + 1.5 {
                bad += 1
                if bad >= 2 { break }
                continue
            }
            let col = rowColor(q, a, -b)
            recent = recent.enumerated().map { ch, v in v * 0.5 + col[ch] * 0.5 }
            let ref = (0..<3).map { ch in rows.reduce(0) { $0 + $1[ch] } / Double(rows.count) }
            let spread = rows.reduce(0) { $0 + cdist($1, ref) } / Double(rows.count)
            if rows.count >= 3 && cdist(recent, ref) > max(26, spread * 2.5) { break }
            rows.append(col)
            bad = 0
            o = no
            samples.append((s, o + (a + b) / 2, o - (a + b) / 2))
        }
    }
    if samples.count < 3 { return nil }

    // 3) fit both edges with lines, trim the ends a little
    let ss = samples.map { $0.s }
    let hi = fitLine(ss, samples.map { $0.hi })
    let lo = fitLine(ss, samples.map { $0.lo })
    var s0 = ss.min()!, s1 = ss.max()!
    let trim = min(W * 0.15, (s1 - s0) * 0.1)
    s0 += trim
    s1 -= trim
    let inset = W * 0.03 + 0.7
    func at(_ s: Double, _ e: Double) -> Pt { add(add(center, mul(d, s)), mul(uw, e)) }
    let quad = [at(s0, hi(s0) - inset), at(s1, hi(s1) - inset), at(s1, lo(s1) + inset), at(s0, lo(s0) + inset)]
    return (quad, s1 - s0)
}

/// Re-points at equal spacing.
func resample(_ pts: [Pt], _ spacing: Double) -> [Pt] {
    if pts.count < 2 { return pts }
    var out = [pts[0]]
    var carry = 0.0
    for i in 1..<pts.count {
        let a = pts[i - 1], b = pts[i]
        let l = len(sub(b, a))
        var t = spacing - carry
        while t <= l {
            out.append(add(a, mul(sub(b, a), t / l)))
            t += spacing
        }
        carry = l - (t - spacing)
    }
    let last = pts[pts.count - 1]
    if len(sub(last, out[out.count - 1])) > spacing * 0.3 { out.append(last) }
    return out
}

/// Moving average (ends stay put).
func smoothNums(_ vals: [Double], _ r: Int) -> [Double] {
    if r < 1 { return vals }
    return vals.indices.map { i in
        let a = max(0, i - r), b = min(vals.count - 1, i + r)
        let k = min(i - a, b - i)
        let lo = i - k, hi = i + k
        var s = 0.0
        for j in lo...hi { s += vals[j] }
        return s / Double(hi - lo + 1)
    }
}

func smoothPts(_ vals: [Pt], _ r: Int) -> [Pt] {
    if r < 1 { return vals }
    return vals.indices.map { i in
        let a = max(0, i - r), b = min(vals.count - 1, i + r)
        let k = min(i - a, b - i)
        let lo = i - k, hi = i + k
        var x = 0.0, y = 0.0
        for j in lo...hi {
            x += vals[j].x
            y += vals[j].y
        }
        return Pt(x / Double(hi - lo + 1), y / Double(hi - lo + 1))
    }
}

private func normals(_ pts: [Pt]) -> [Pt] {
    pts.indices.map { i in perp(norm(sub(pts[min(pts.count - 1, i + 1)], pts[max(0, i - 1)]))) }
}

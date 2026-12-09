// Replays a StrapFitCore ScenePlan with CoreGraphics. Port of the drawing half of src/render/scene.ts,
// strapMesh.ts and photoBody.ts. Contexts must be y-down (UIGraphicsImageRenderer, SwiftUI Canvas).
import CoreGraphics
import Foundation
import StrapFitCore

/// Images the plan refers to.
struct SceneAssets {
    /// Cutout of the guitar (for `.guitar`).
    var cutout: CGImage?
    /// Straightened strap strip (for `.texturedTriangles`). Convert `plan.strip` once and reuse it.
    var strip: CGImage?

    init(cutout: CGImage? = nil, strip: CGImage? = nil) {
        self.cutout = cutout
        self.strip = strip
    }
}

final class SceneRenderer: @unchecked Sendable {
    static let shared = SceneRenderer()

    private let bodies = PhotoBodyAssets.shared
    private var tiles: [PatternId: CGImage] = [:]
    private let lock = NSLock()

    var hasPhotoBody: Bool { bodies.isAvailable }

    /// Draws `plan` under `camera` (screen = scale * scene + offset).
    func draw(_ plan: ScenePlan, camera: Camera, in ctx: CGContext, assets: SceneAssets) {
        ctx.saveGState()
        ctx.translateBy(x: camera.ox, y: camera.oy)
        ctx.scaleBy(x: camera.scale, y: camera.scale)
        ctx.interpolationQuality = .high
        run(plan.commands, ctx, camera.scale, assets)
        ctx.restoreGState()
    }

    // MARK: Commands

    private func run(_ cmds: [DrawCommand], _ ctx: CGContext, _ scale: Double, _ assets: SceneAssets) {
        for c in cmds {
            switch c {
            case .fill(let path, let paint, let shadow):
                fill(path, paint, shadow, ctx, scale)
            case .stroke(let path, let paint, let style):
                stroke(path, paint, style, ctx, scale)
            case .clip(let path, let inner):
                ctx.saveGState()
                ctx.addPath(Self.cgPath(path))
                ctx.clip()
                run(inner, ctx, scale, assets)
                ctx.restoreGState()
            case .texturedTriangles(let tris):
                if let strip = assets.strip { drawTriangles(tris, strip, ctx) }
            case .guitar(let sim, let shadow):
                if let img = assets.cutout { drawGuitar(img, sim, shadow, ctx, scale) }
            case .photoBody(let placement):
                drawPhotoBody(placement, ctx)
            }
        }
    }

    // MARK: Paths and paints

    static func cgPath(_ p: Path) -> CGPath {
        let out = CGMutablePath()
        for e in p.elements {
            switch e {
            case .move(let a): out.move(to: CGPoint(x: a.x, y: a.y))
            case .line(let a): out.addLine(to: CGPoint(x: a.x, y: a.y))
            case .quad(let c, let a): out.addQuadCurve(to: CGPoint(x: a.x, y: a.y), control: CGPoint(x: c.x, y: c.y))
            case .cubic(let c1, let c2, let a):
                out.addCurve(to: CGPoint(x: a.x, y: a.y), control1: CGPoint(x: c1.x, y: c1.y), control2: CGPoint(x: c2.x, y: c2.y))
            case .close: out.closeSubpath()
            }
        }
        return out
    }

    private func gradient(_ stops: [GradientStop]) -> CGGradient? {
        let colors = stops.map { PatternTiles.cg($0.color) } as CFArray
        let locs = stops.map { CGFloat($0.offset) }
        return CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors, locations: locs)
    }

    private func tile(_ id: PatternId) -> CGImage {
        lock.lock()
        defer { lock.unlock() }
        if let t = tiles[id] { return t }
        let t = PatternTiles.tile(id)
        tiles[id] = t
        return t
    }

    /// Fills the current clip region with `paint`.
    private func paintClip(_ paint: Paint, _ ctx: CGContext) {
        let area = ctx.boundingBoxOfClipPath
        if area.isNull || area.isEmpty || area.isInfinite { return }
        switch paint {
        case .color(let c):
            ctx.setFillColor(PatternTiles.cg(c))
            ctx.fill(area)
        case .linear(let from, let to, let stops):
            if let g = gradient(stops) {
                ctx.drawLinearGradient(g, start: CGPoint(x: from.x, y: from.y), end: CGPoint(x: to.x, y: to.y),
                                       options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
            }
        case .radial(let c0, let r0, let c1, let r1, let stops):
            if let g = gradient(stops) {
                ctx.drawRadialGradient(g, startCenter: CGPoint(x: c0.x, y: c0.y), startRadius: r0,
                                       endCenter: CGPoint(x: c1.x, y: c1.y), endRadius: r1, options: [])
            }
        case .pattern(let id, let tileCm):
            let img = tile(id)
            let x0 = (area.minX / tileCm).rounded(.down), x1 = (area.maxX / tileCm).rounded(.up)
            let y0 = (area.minY / tileCm).rounded(.down), y1 = (area.maxY / tileCm).rounded(.up)
            // Guard against absurd loops when the clip is huge.
            guard (x1 - x0) * (y1 - y0) < 40000 else { return }
            var j = y0
            while j < y1 {
                var i = x0
                while i < x1 {
                    drawImageFlipped(img, in: CGRect(x: i * tileCm, y: j * tileCm, width: tileCm, height: tileCm), ctx: ctx)
                    i += 1
                }
                j += 1
            }
        }
    }

    private func applyShadow(_ s: Shadow, _ ctx: CGContext, _ scale: Double) {
        // CoreGraphics shadows are in device units (not affected by the CTM).
        ctx.setShadow(offset: CGSize(width: s.offset.x * scale, height: s.offset.y * scale), blur: s.blur * scale,
                      color: PatternTiles.cg(s.color))
    }

    private func fill(_ path: Path, _ paint: Paint, _ shadow: Shadow?, _ ctx: CGContext, _ scale: Double) {
        ctx.saveGState()
        defer { ctx.restoreGState() }
        let p = Self.cgPath(path)
        if case .color(let c) = paint {
            if let s = shadow { applyShadow(s, ctx, scale) }
            ctx.setFillColor(PatternTiles.cg(c))
            ctx.addPath(p)
            ctx.fillPath(using: .winding)
            return
        }
        if let s = shadow {
            // Gradients and patterns carry no shadow: cast it from an opaque solid fill of the same path first.
            ctx.saveGState()
            applyShadow(s, ctx, scale)
            ctx.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
            ctx.addPath(p)
            ctx.fillPath(using: .winding)
            ctx.restoreGState()
        }
        ctx.addPath(p)
        ctx.clip()
        paintClip(paint, ctx)
    }

    private func stroke(_ path: Path, _ paint: Paint, _ style: StrokeStyle, _ ctx: CGContext, _ scale: Double) {
        ctx.saveGState()
        defer { ctx.restoreGState() }
        ctx.setLineWidth(style.width)
        ctx.setLineCap(style.cap == .round ? .round : .butt)
        ctx.setLineJoin(style.join == .round ? .round : .miter)
        if !style.dash.isEmpty { ctx.setLineDash(phase: 0, lengths: style.dash.map { CGFloat($0) }) }
        ctx.addPath(Self.cgPath(path))
        if case .color(let c) = paint {
            ctx.setStrokeColor(PatternTiles.cg(c))
            ctx.strokePath()
            return
        }
        ctx.replacePathWithStrokedPath()
        ctx.clip()
        paintClip(paint, ctx)
    }

    // MARK: Strap, guitar, body

    private func drawTriangles(_ tris: [TexturedTriangle], _ strip: CGImage, _ ctx: CGContext) {
        let W = Double(strip.width), H = Double(strip.height)
        for t in tris {
            let minX = max(0, t.srcMinX.rounded(.down)), maxX = min(W, t.srcMaxX.rounded(.up))
            guard maxX > minX, let part = strip.cropping(to: CGRect(x: minX, y: 0, width: maxX - minX, height: H)) else { continue }
            ctx.saveGState()
            ctx.move(to: CGPoint(x: t.clip0.x, y: t.clip0.y))
            ctx.addLine(to: CGPoint(x: t.clip1.x, y: t.clip1.y))
            ctx.addLine(to: CGPoint(x: t.clip2.x, y: t.clip2.y))
            ctx.closePath()
            ctx.clip()
            ctx.concatenate(CGAffineTransform(a: t.a, b: t.b, c: t.c, d: t.d, tx: t.e, ty: t.f))
            drawImageFlipped(part, in: CGRect(x: minX, y: 0, width: maxX - minX, height: H), ctx: ctx)
            ctx.restoreGState()
        }
    }

    private func drawGuitar(_ img: CGImage, _ sim: Similarity, _ shadow: Shadow, _ ctx: CGContext, _ scale: Double) {
        ctx.saveGState()
        applyShadow(shadow, ctx, scale)
        let c = cos(sim.angle) * sim.scale, s = sin(sim.angle) * sim.scale
        ctx.concatenate(CGAffineTransform(a: c, b: s, c: -s, d: c, tx: sim.tx, ty: sim.ty))
        drawImageFlipped(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height), ctx: ctx)
        ctx.restoreGState()
    }

    private func drawPhotoBody(_ p: PhotoBodyPlacement, _ ctx: CGContext) {
        guard let pair = bodies.pair(p.gender) else { return }
        let res = PHOTO_BODY_RES
        let w = Double(pair.body.width) / res, h = Double(pair.body.height) / res
        ctx.saveGState()
        ctx.concatenate(CGAffineTransform(a: p.scale, b: 0, c: 0, d: p.scale, tx: p.tx, ty: p.ty))
        if let outfit = p.outfit, let shirt = bodies.shirt(for: p.gender, outfit: outfit) {
            // Upper part: recolored shirt. Lower part: original image (1px overlap hides the seam).
            let y = PHOTO_SHIRT_HEIGHT - 1
            if let lower = pair.body.cropping(to: CGRect(x: 0, y: y * res, width: w * res, height: (h - y) * res)) {
                drawImageFlipped(lower, in: CGRect(x: 0, y: y, width: w, height: h - y), ctx: ctx)
            }
            drawImageFlipped(shirt, in: CGRect(x: 0, y: 0, width: w, height: PHOTO_SHIRT_HEIGHT), ctx: ctx)
        } else {
            drawImageFlipped(pair.body, in: CGRect(x: 0, y: 0, width: w, height: h), ctx: ctx)
        }
        ctx.restoreGState()
    }
}

extension ScenePlan {
    /// The strap strip as a CGImage. Cache the result per strap/length/lighting.
    func stripImage() -> CGImage? {
        strip.flatMap { ImageBridge.cgImage(from: $0.image) }
    }
}

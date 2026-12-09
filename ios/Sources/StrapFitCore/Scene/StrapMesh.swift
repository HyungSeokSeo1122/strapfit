// Port of src/render/strapMesh.ts: strap band geometry as draw commands.
import Foundation

/// Cumulative distance along points, starting at `start` (dir -1 counts down).
public func cumulative(_ pts: [Pt], start: Double = 0, dir: Double = 1) -> [Double] {
    var out = [start]
    if pts.count < 2 { return out }
    for i in 1..<pts.count { out.append(out[i - 1] + dir * hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)) }
    return out
}

/// Left and right edges of a band of `width` around the center line.
public func bandEdges(_ pts: [Pt], width: Double) -> (left: [Pt], right: [Pt]) {
    var L: [Pt] = [], R: [Pt] = []
    for i in 0..<pts.count {
        let a = pts[max(0, i - 1)], b = pts[min(pts.count - 1, i + 1)]
        let n = perp(norm(sub(b, a)))
        L.append(add(pts[i], mul(n, width / 2)))
        R.append(sub(pts[i], mul(n, width / 2)))
    }
    return (L, R)
}

/// Affine src triangle -> dst triangle, clip grown slightly so seams do not show.
func texturedTriangle(_ s0: Pt, _ s1: Pt, _ s2: Pt, _ d0: Pt, _ d1: Pt, _ d2: Pt, grow: Double, imgWidth: Double) -> TexturedTriangle? {
    let cx = (d0.x + d1.x + d2.x) / 3, cy = (d0.y + d1.y + d2.y) / 3
    func g(_ p: Pt) -> Pt {
        let dx = p.x - cx, dy = p.y - cy
        var l = hypot(dx, dy)
        if l == 0 { l = 1 }
        return Pt(p.x + dx / l * grow, p.y + dy / l * grow)
    }
    let den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y)
    if abs(den) < 1e-9 { return nil }
    let a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den
    let b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den
    let c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den
    let d = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den
    let e = d0.x - a * s0.x - c * s0.y
    let f = d0.y - b * s0.x - d * s0.y
    let minX = max(0, (min(s0.x, s1.x, s2.x)).rounded(.down) - 2)
    let maxX = min(imgWidth, (max(s0.x, s1.x, s2.x)).rounded(.up) + 2)
    if maxX <= minX { return nil }
    return TexturedTriangle(clip0: g(d0), clip1: g(d1), clip2: g(d2), a: a, b: b, c: c, d: d, e: e, f: f, srcMinX: minX, srcMaxX: maxX)
}

/// Patterned band: shadow, textured triangles, darker edges.
public func texturedBandCommands(pts: [Pt], s: [Double], width: Double, strip: Strip, worldPerPx: Double) -> [DrawCommand] {
    if pts.count < 2 { return [] }
    let (L, R) = bandEdges(pts, width: width)
    let H = Double(strip.image.height), W = Double(strip.image.width)
    func u(_ i: Int) -> Double { max(0, min(W, s[i] * strip.pxPerCm)) }

    var out: [DrawCommand] = []
    out.append(.fill(.polyline(L + R.reversed(), closed: true), .color(Color(40, 30, 25)),
                     shadow: Shadow(color: Color(0, 0, 0, 0.3), blur: 0.9, offset: Pt(0, 0.35))))
    let grow = worldPerPx * 0.6
    var tris: [TexturedTriangle] = []
    for i in 0..<(pts.count - 1) {
        let u0 = u(i), u1 = u(i + 1)
        if let t = texturedTriangle(Pt(u0, 0), Pt(u1, 0), Pt(u1, H), L[i], L[i + 1], R[i + 1], grow: grow, imgWidth: W) { tris.append(t) }
        if let t = texturedTriangle(Pt(u0, 0), Pt(u1, H), Pt(u0, H), L[i], R[i + 1], R[i], grow: grow, imgWidth: W) { tris.append(t) }
    }
    out.append(.texturedTriangles(tris))
    for side in [L, R] {
        out.append(.stroke(.polyline(side), .color(Color(0, 0, 0, 0.35)), StrokeStyle(width: max(0.12, worldPerPx))))
    }
    return out
}

/// Plain brown band (when no strap pattern is chosen).
public func solidBandCommands(pts: [Pt], width: Double) -> [DrawCommand] {
    if pts.count < 2 { return [] }
    let p = Path.polyline(pts)
    return [
        .stroke(p, .color(Color(hex: "#4e2e1b")!), StrokeStyle(width: width, cap: .butt, join: .round)),
        .stroke(p, .color(Color(hex: "#6f4429")!), StrokeStyle(width: width * 0.86, cap: .butt, join: .round)),
    ]
}

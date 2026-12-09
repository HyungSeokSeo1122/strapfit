// Port of src/lib/geometry.ts
import Foundation

public struct Pt: Codable, Hashable, Sendable {
    public var x: Double
    public var y: Double
    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
    public init(_ x: Double, _ y: Double) {
        self.x = x
        self.y = y
    }
    public static let zero = Pt(0, 0)

    public static func + (a: Pt, b: Pt) -> Pt { add(a, b) }
    public static func - (a: Pt, b: Pt) -> Pt { sub(a, b) }
    public static func * (a: Pt, k: Double) -> Pt { mul(a, k) }
}

public func add(_ a: Pt, _ b: Pt) -> Pt { Pt(a.x + b.x, a.y + b.y) }
public func sub(_ a: Pt, _ b: Pt) -> Pt { Pt(a.x - b.x, a.y - b.y) }
public func mul(_ a: Pt, _ k: Double) -> Pt { Pt(a.x * k, a.y * k) }
public func dot(_ a: Pt, _ b: Pt) -> Double { a.x * b.x + a.y * b.y }
public func len(_ a: Pt) -> Double { hypot(a.x, a.y) }
public func norm(_ a: Pt) -> Pt {
    var l = len(a)
    if l == 0 { l = 1 }
    return Pt(a.x / l, a.y / l)
}
public func lerp(_ a: Pt, _ b: Pt, _ t: Double) -> Pt { Pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) }
public func perp(_ a: Pt) -> Pt { Pt(-a.y, a.x) }

/// JavaScript Math.round (halves round up).
@inline(__always) func jsRound(_ v: Double) -> Double { (v + 0.5).rounded(.down) }
@inline(__always) func clamp(_ v: Double, _ a: Double, _ b: Double) -> Double { max(a, min(b, v)) }

/// 2D rotation, scale and translation (maps a point p to world).
public struct Similarity: Codable, Hashable, Sendable {
    public var scale: Double
    public var angle: Double
    public var tx: Double
    public var ty: Double
    public init(scale: Double, angle: Double, tx: Double, ty: Double) {
        self.scale = scale
        self.angle = angle
        self.tx = tx
        self.ty = ty
    }
}

public func applySim(_ s: Similarity, _ p: Pt) -> Pt {
    let c = cos(s.angle) * s.scale
    let n = sin(s.angle) * s.scale
    return Pt(c * p.x - n * p.y + s.tx, n * p.x + c * p.y + s.ty)
}

/// Long axis (principal component) of the opaque pixels of a shape.
public struct Axis: Codable, Hashable, Sendable {
    public var center: Pt
    public var dir: Pt
    public var minP: Double
    public var maxP: Double
    public var lengthPx: Double
    public init(center: Pt, dir: Pt, minP: Double, maxP: Double, lengthPx: Double) {
        self.center = center
        self.dir = dir
        self.minP = minP
        self.maxP = maxP
        self.lengthPx = lengthPx
    }
}

/// Finds the guitar's long axis from the alpha channel (alpha > 128), sampling every `step` pixels.
public func principalAxis(_ mask: PixelBuffer, step: Int = 2) -> Axis? {
    let w = mask.width, h = mask.height
    let d = mask.data
    var n = 0.0, sx = 0.0, sy = 0.0
    for y in stride(from: 0, to: h, by: step) {
        for x in stride(from: 0, to: w, by: step) where d[(y * w + x) * 4 + 3] > 128 {
            n += 1
            sx += Double(x)
            sy += Double(y)
        }
    }
    if n < 10 { return nil }
    let mx = sx / n, my = sy / n
    var cxx = 0.0, cxy = 0.0, cyy = 0.0
    for y in stride(from: 0, to: h, by: step) {
        for x in stride(from: 0, to: w, by: step) where d[(y * w + x) * 4 + 3] > 128 {
            let dx = Double(x) - mx, dy = Double(y) - my
            cxx += dx * dx
            cxy += dx * dy
            cyy += dy * dy
        }
    }
    let theta = 0.5 * atan2(2 * cxy, cxx - cyy)
    let dir = Pt(cos(theta), sin(theta))
    var minP = Double.infinity, maxP = -Double.infinity
    for y in stride(from: 0, to: h, by: step) {
        for x in stride(from: 0, to: w, by: step) where d[(y * w + x) * 4 + 3] > 128 {
            let p = (Double(x) - mx) * dir.x + (Double(y) - my) * dir.y
            if p < minP { minP = p }
            if p > maxP { maxP = p }
        }
    }
    return Axis(center: Pt(mx, my), dir: dir, minP: minP, maxP: maxP, lengthPx: maxP - minP + Double(step))
}

public struct CubicSegment: Hashable, Sendable {
    public var c1: Pt
    public var c2: Pt
    public var to: Pt
}

public struct SmoothPath: Hashable, Sendable {
    public var start: Pt
    public var segments: [CubicSegment]
    public var closed: Bool
}

/// Catmull-Rom curve through the points, as cubic Bezier segments (same math as smoothPath in the web app).
public func smoothPath(_ pts: [Pt], closed: Bool) -> SmoothPath? {
    let n = pts.count
    if n < 2 { return nil }
    func get(_ i: Int) -> Pt { closed ? pts[((i % n) + n) % n] : pts[max(0, min(n - 1, i))] }
    var segs: [CubicSegment] = []
    let count = closed ? n : n - 1
    for i in 0..<count {
        let p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2)
        segs.append(CubicSegment(
            c1: Pt(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6),
            c2: Pt(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6),
            to: p2))
    }
    return SmoothPath(start: pts[0], segments: segs, closed: closed)
}

/// Points along a quadratic Bezier curve.
public func quadPoints(_ a: Pt, _ c: Pt, _ b: Pt, steps: Int = 24) -> [Pt] {
    (0...steps).map { i in
        let t = Double(i) / Double(steps)
        let u = 1 - t
        return Pt(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y)
    }
}

public func polylineLength(_ pts: [Pt]) -> Double {
    var s = 0.0
    if pts.count < 2 { return 0 }
    for i in 1..<pts.count { s += len(sub(pts[i], pts[i - 1])) }
    return s
}

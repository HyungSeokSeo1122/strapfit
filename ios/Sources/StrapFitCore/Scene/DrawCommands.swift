// Backend-neutral drawing description. The Apple layer replays these with CoreGraphics.
// All coordinates are scene units (cm). Canvas conventions: y points down, shadow blur matches canvas shadowBlur.
import Foundation

public struct Color: Codable, Hashable, Sendable {
    /// 0...255
    public var r: Double, g: Double, b: Double
    /// 0...1
    public var a: Double
    public init(_ r: Double, _ g: Double, _ b: Double, _ a: Double = 1) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }

    /// "#rrggbb"
    public init?(hex: String) {
        guard hex.count == 7, hex.hasPrefix("#"), let n = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(Double(n >> 16), Double((n >> 8) & 255), Double(n & 255))
    }

    public func shaded(_ amt: Double) -> Color {
        Color(clamp(r + amt, 0, 255), clamp(g + amt, 0, 255), clamp(b + amt, 0, 255), a)
    }
}

public struct GradientStop: Hashable, Sendable {
    public var offset: Double
    public var color: Color
    public init(_ offset: Double, _ color: Color) {
        self.offset = offset
        self.color = color
    }
}

public enum Paint: Hashable, Sendable {
    case color(Color)
    case linear(from: Pt, to: Pt, stops: [GradientStop])
    case radial(c0: Pt, r0: Double, c1: Pt, r1: Double, stops: [GradientStop])
    /// Repeating cloth pattern. One tile is `tileCm` wide, anchored at the scene origin.
    case pattern(PatternId, tileCm: Double)
}

public enum PathElement: Hashable, Sendable {
    case move(Pt)
    case line(Pt)
    case quad(c: Pt, to: Pt)
    case cubic(c1: Pt, c2: Pt, to: Pt)
    case close
}

public struct Path: Hashable, Sendable {
    public var elements: [PathElement] = []
    public init() {}

    public mutating func move(_ p: Pt) { elements.append(.move(p)) }
    public mutating func line(_ p: Pt) { elements.append(.line(p)) }
    public mutating func quad(_ c: Pt, _ p: Pt) { elements.append(.quad(c: c, to: p)) }
    public mutating func cubic(_ c1: Pt, _ c2: Pt, _ p: Pt) { elements.append(.cubic(c1: c1, c2: c2, to: p)) }
    public mutating func close() { elements.append(.close) }

    public static func polyline(_ pts: [Pt], closed: Bool = false) -> Path {
        var p = Path()
        guard let f = pts.first else { return p }
        p.move(f)
        for q in pts.dropFirst() { p.line(q) }
        if closed { p.close() }
        return p
    }

    public static func rect(x0: Double, y0: Double, x1: Double, y1: Double) -> Path {
        polyline([Pt(x0, y0), Pt(x1, y0), Pt(x1, y1), Pt(x0, y1)], closed: true)
    }

    /// Closed Catmull-Rom (or open) curve through the points.
    public static func smooth(_ pts: [Pt], closed: Bool) -> Path {
        var p = Path()
        guard let s = smoothPath(pts, closed: closed) else { return p }
        p.move(s.start)
        for seg in s.segments { p.cubic(seg.c1, seg.c2, seg.to) }
        if closed { p.close() }
        return p
    }

    /// Ellipse as four cubic curves.
    public static func ellipse(center c: Pt, rx: Double, ry: Double, rotation: Double = 0) -> Path {
        let k = 0.5522847498307936
        let cr = cos(rotation), sr = sin(rotation)
        func P(_ x: Double, _ y: Double) -> Pt { Pt(c.x + x * cr - y * sr, c.y + x * sr + y * cr) }
        var p = Path()
        p.move(P(rx, 0))
        p.cubic(P(rx, ry * k), P(rx * k, ry), P(0, ry))
        p.cubic(P(-rx * k, ry), P(-rx, ry * k), P(-rx, 0))
        p.cubic(P(-rx, -ry * k), P(-rx * k, -ry), P(0, -ry))
        p.cubic(P(rx * k, -ry), P(rx, -ry * k), P(rx, 0))
        p.close()
        return p
    }

    public static func circle(center: Pt, r: Double) -> Path { ellipse(center: center, rx: r, ry: r) }
}

public struct Shadow: Hashable, Sendable {
    public var color: Color
    public var blur: Double
    public var offset: Pt
    public init(color: Color, blur: Double, offset: Pt) {
        self.color = color
        self.blur = blur
        self.offset = offset
    }
}

public enum LineCap: Hashable, Sendable { case butt, round }
public enum LineJoin: Hashable, Sendable { case miter, round }

public struct StrokeStyle: Hashable, Sendable {
    public var width: Double
    public var cap: LineCap = .butt
    public var join: LineJoin = .miter
    public var dash: [Double] = []
    public init(width: Double, cap: LineCap = .butt, join: LineJoin = .miter, dash: [Double] = []) {
        self.width = width
        self.cap = cap
        self.join = join
        self.dash = dash
    }
}

/// One triangle of a strap band. To draw: clip to (clip0, clip1, clip2), concatenate `affine` (a, b, c, d, e, f as in
/// canvas transform()), then draw the strip image columns srcMinX..<srcMaxX at the same coordinates.
public struct TexturedTriangle: Hashable, Sendable {
    public var clip0: Pt, clip1: Pt, clip2: Pt
    public var a: Double, b: Double, c: Double, d: Double, e: Double, f: Double
    public var srcMinX: Double, srcMaxX: Double
}

public struct PhotoBodyPlacement: Hashable, Sendable {
    public var gender: Gender
    public var outfit: Outfit?
    /// Image px -> scene cm: x' = scale * x + tx, y' = scale * y + ty. Image is in 1x units (file is 2x).
    public var scale: Double
    public var tx: Double
    public var ty: Double
}

public indirect enum DrawCommand: Hashable, Sendable {
    case fill(Path, Paint, shadow: Shadow? = nil)
    case stroke(Path, Paint, StrokeStyle)
    /// Draw `commands` clipped to the path.
    case clip(Path, [DrawCommand])
    /// Triangles that sample the plan's `strip` image.
    case texturedTriangles([TexturedTriangle])
    /// Draw the guitar cutout under this transform (cutout px -> scene cm) with a shadow.
    case guitar(Similarity, Shadow)
    /// Draw the bundled photo mannequin (recolored shirt when outfit is set).
    case photoBody(PhotoBodyPlacement)
}

public struct ScenePlan: Sendable {
    /// Replay in order, under camera transform x_screen = scale * x + ox.
    public var commands: [DrawCommand]
    /// Image sampled by `.texturedTriangles` (nil when no strap is selected).
    public var strip: Strip?
    /// Scene info for UI (e.g. slider labels).
    public var strapTotalCm: Double?
}

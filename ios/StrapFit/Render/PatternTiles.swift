// Cloth pattern tiles drawn in code. Port of flannelTile/denimTile in src/render/clothes.ts.
import CoreGraphics
import StrapFitCore

enum PatternTiles {
    /// Tile size in px (clothes.ts TILE).
    static let size = 192

    /// Same generator as the web app's `rand(seed)`.
    struct Rand {
        var s: Int
        init(_ seed: Int) { s = seed }
        mutating func next() -> Double {
            s = (s * 16807) % 2147483647
            return Double(s - 1) / 2147483646
        }
    }

    static func makeContext(_ w: Int, _ h: Int) -> CGContext {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
        // Work in a y-down coordinate system like canvas.
        ctx.translateBy(x: 0, y: CGFloat(h))
        ctx.scaleBy(x: 1, y: -1)
        return ctx
    }

    static func cg(_ c: Color) -> CGColor {
        CGColor(srgbRed: c.r / 255, green: c.g / 255, blue: c.b / 255, alpha: c.a)
    }

    static func tile(_ p: PatternId) -> CGImage {
        switch p {
        case .flannel: return flannel()
        case .denim: return denim()
        }
    }

    private static func flannel() -> CGImage {
        let T = CGFloat(size)
        let g = makeContext(size, size)
        g.setFillColor(CGColor(srgbRed: 0xa3 / 255, green: 0x2c / 255, blue: 0x26 / 255, alpha: 1))
        g.fill(CGRect(x: 0, y: 0, width: T, height: T))
        let bands: [(CGFloat, CGFloat, Color)] = [
            (0, 64, Color(18, 14, 16, 0.72)),
            (104, 16, Color(18, 14, 16, 0.55)),
            (140, 6, Color(240, 226, 200, 0.35)),
            (168, 6, Color(18, 14, 16, 0.6)),
        ]
        for (o, w, col) in bands {
            g.setFillColor(cg(col))
            g.fill(CGRect(x: o, y: 0, width: w, height: T))
            g.fill(CGRect(x: 0, y: o, width: T, height: w))
        }
        g.setAlpha(0.08)
        g.setStrokeColor(CGColor(gray: 0, alpha: 1))
        g.setLineWidth(1)
        var i = -size
        while i < size * 2 {
            g.move(to: CGPoint(x: i, y: 0))
            g.addLine(to: CGPoint(x: i + size, y: size))
            g.strokePath()
            i += 3
        }
        return g.makeImage()!
    }

    private static func denim() -> CGImage {
        let T = CGFloat(size)
        let g = makeContext(size, size)
        g.setFillColor(CGColor(srgbRed: 0x34 / 255, green: 0x53 / 255, blue: 0x7e / 255, alpha: 1))
        g.fill(CGRect(x: 0, y: 0, width: T, height: T))
        var r = Rand(7)
        var i = -size
        while i < size * 2 {
            let light = r.next() > 0.5
            let a = 0.1 + r.next() * 0.12
            g.setStrokeColor(light ? CGColor(srgbRed: 220 / 255, green: 230 / 255, blue: 245 / 255, alpha: a)
                                   : CGColor(srgbRed: 10 / 255, green: 20 / 255, blue: 40 / 255, alpha: a))
            g.setLineWidth(1.4)
            g.move(to: CGPoint(x: i, y: size))
            g.addLine(to: CGPoint(x: Double(i) + T * 0.5, y: 0))
            g.strokePath()
            i += 4
        }
        // Speckle noise on every pixel.
        if let data = g.data {
            let bytes = data.assumingMemoryBound(to: UInt8.self)
            let stride = g.bytesPerRow
            for y in 0..<size {
                for x in 0..<size {
                    let n = (r.next() - 0.5) * 26
                    let o = y * stride + x * 4
                    for j in 0..<3 { bytes[o + j] = UInt8(max(0, min(255, Double(bytes[o + j]) + n))) }
                }
            }
        }
        return g.makeImage()!
    }
}

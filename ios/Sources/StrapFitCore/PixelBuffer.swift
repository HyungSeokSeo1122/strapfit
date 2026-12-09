import Foundation

public struct RGBA8: Hashable, Sendable {
    public var r: UInt8, g: UInt8, b: UInt8, a: UInt8
    public init(_ r: UInt8, _ g: UInt8, _ b: UInt8, _ a: UInt8 = 255) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }
}

/// Straight (non-premultiplied) RGBA8 image, row-major. The Apple layer converts CGImage <-> PixelBuffer.
public struct PixelBuffer: Hashable, Sendable {
    public let width: Int
    public let height: Int
    public var data: [UInt8]

    public init(width: Int, height: Int, data: [UInt8]) {
        precondition(width >= 0 && height >= 0 && data.count == width * height * 4, "bad PixelBuffer size")
        self.width = width
        self.height = height
        self.data = data
    }

    /// A buffer filled with one color (transparent by default).
    public static func blank(width: Int, height: Int, fill: RGBA8 = RGBA8(0, 0, 0, 0)) -> PixelBuffer {
        let w = max(1, width), h = max(1, height)
        var d = [UInt8](repeating: 0, count: w * h * 4)
        if fill != RGBA8(0, 0, 0, 0) {
            for i in 0..<(w * h) {
                d[i * 4] = fill.r
                d[i * 4 + 1] = fill.g
                d[i * 4 + 2] = fill.b
                d[i * 4 + 3] = fill.a
            }
        }
        return PixelBuffer(width: w, height: h, data: d)
    }

    @inline(__always) public func inBounds(_ x: Int, _ y: Int) -> Bool { x >= 0 && y >= 0 && x < width && y < height }

    public func pixel(_ x: Int, _ y: Int) -> RGBA8 {
        let i = (y * width + x) * 4
        return RGBA8(data[i], data[i + 1], data[i + 2], data[i + 3])
    }

    public func alpha(_ x: Int, _ y: Int) -> UInt8 { data[(y * width + x) * 4 + 3] }

    public mutating func setPixel(_ x: Int, _ y: Int, _ c: RGBA8) {
        let i = (y * width + x) * 4
        data[i] = c.r
        data[i + 1] = c.g
        data[i + 2] = c.b
        data[i + 3] = c.a
    }

    /// Copy of the rectangle (clamped to the image). Returns nil when empty.
    public func cropped(x: Int, y: Int, width w: Int, height h: Int) -> PixelBuffer? {
        let x0 = max(0, x), y0 = max(0, y)
        let x1 = min(width, x + w), y1 = min(height, y + h)
        if x1 <= x0 || y1 <= y0 { return nil }
        let cw = x1 - x0, ch = y1 - y0
        var out = [UInt8](repeating: 0, count: cw * ch * 4)
        for row in 0..<ch {
            let s = ((y0 + row) * width + x0) * 4
            let d = row * cw * 4
            out.replaceSubrange(d..<(d + cw * 4), with: data[s..<(s + cw * 4)])
        }
        return PixelBuffer(width: cw, height: ch, data: out)
    }

    /// Resize. Bilinear when enlarging, box average when shrinking.
    public func resized(width nw: Int, height nh: Int) -> PixelBuffer {
        let tw = max(1, nw), th = max(1, nh)
        if tw == width && th == height { return self }
        var out = [UInt8](repeating: 0, count: tw * th * 4)
        let sx = Double(width) / Double(tw), sy = Double(height) / Double(th)
        for y in 0..<th {
            for x in 0..<tw {
                let o = (y * tw + x) * 4
                if sx > 1 || sy > 1 {
                    let x0 = Int((Double(x) * sx).rounded(.down)), x1 = min(width, max(x0 + 1, Int((Double(x + 1) * sx).rounded(.up))))
                    let y0 = Int((Double(y) * sy).rounded(.down)), y1 = min(height, max(y0 + 1, Int((Double(y + 1) * sy).rounded(.up))))
                    var acc = [Double](repeating: 0, count: 4)
                    var n = 0.0
                    for yy in y0..<y1 {
                        for xx in x0..<x1 {
                            let i = (yy * width + xx) * 4
                            for c in 0..<4 { acc[c] += Double(data[i + c]) }
                            n += 1
                        }
                    }
                    for c in 0..<4 { out[o + c] = UInt8(clamp((acc[c] / n).rounded(), 0, 255)) }
                } else {
                    let u = (Double(x) + 0.5) * sx - 0.5, v = (Double(y) + 0.5) * sy - 0.5
                    let px = bilinear(u, v)
                    for c in 0..<4 { out[o + c] = UInt8(clamp(px[c].rounded(), 0, 255)) }
                }
            }
        }
        return PixelBuffer(width: tw, height: th, data: out)
    }

    /// Bilinear sample (edge clamped); returns r, g, b, a as doubles.
    public func bilinear(_ u: Double, _ v: Double) -> [Double] {
        let x0 = max(0, min(width - 1, Int(u.rounded(.down)))), y0 = max(0, min(height - 1, Int(v.rounded(.down))))
        let x1 = min(width - 1, x0 + 1), y1 = min(height - 1, y0 + 1)
        let fx = clamp(u - Double(x0), 0, 1), fy = clamp(v - Double(y0), 0, 1)
        var out = [Double](repeating: 0, count: 4)
        for c in 0..<4 {
            let a = Double(data[(y0 * width + x0) * 4 + c]), b = Double(data[(y0 * width + x1) * 4 + c])
            let d = Double(data[(y1 * width + x0) * 4 + c]), e = Double(data[(y1 * width + x1) * 4 + c])
            out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy
        }
        return out
    }

    /// Copies `src` into self with its top-left at (x, y), clipped. No blending.
    public mutating func blit(_ src: PixelBuffer, x: Int, y: Int) {
        for row in 0..<src.height {
            let dy = y + row
            if dy < 0 || dy >= height { continue }
            let c0 = max(0, -x), c1 = min(src.width, width - x)
            if c1 <= c0 { continue }
            let s = (row * src.width + c0) * 4
            let d = (dy * width + x + c0) * 4
            data.replaceSubrange(d..<(d + (c1 - c0) * 4), with: src.data[s..<(s + (c1 - c0) * 4)])
        }
    }
}

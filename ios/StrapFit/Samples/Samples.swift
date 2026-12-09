// Sample guitar (free CC0 photo) and three hand-drawn straps. Not saved. Port of src/samples/index.ts and draw.ts.
import CoreGraphics
import Foundation
import StrapFitCore

enum Samples {
    /// Samples count as shot under the same light (no automatic brightness correction).
    static let light = RGB(r: 236, g: 233, b: 228)

    /// Strap pin positions in photo coordinates (top horn tip, body bottom). 8px of left padding is included.
    static let electricPins = PinPair(bottom: Pt(248, 1273), top: Pt(74, 642))

    static func isSample(id: String) -> Bool { id.hasPrefix("sample-") }

    static func guitars() -> [LoadedGuitar] {
        guard let url = Bundle.main.url(forResource: "sample-electric", withExtension: "png"),
              let img = ImageBridge.decode(url: url), let photo = ImageBridge.pixelBuffer(from: img),
              let cut = buildCutout(photo: photo, mask: photo) else { return [] }
        // The photo already has a transparent background, so it is also its own mask.
        var g = makeGuitar(name: tr("sample.electric"), kind: .electric, mount: .pins, cut: cut, pins: electricPins,
                           lengthCm: GuitarKind.electric.defaultLengthCm, id: "sample-electric", createdAt: 0)
        g.ambient = light
        return [LoadedGuitar(guitar: g, cutout: cut.cutout)]
    }

    static func straps() -> [LoadedStrap] {
        func strap(_ id: String, _ name: String, _ tex: PixelBuffer?, _ widthCm: Double, _ i: Double) -> LoadedStrap? {
            guard let tex else { return nil }
            return LoadedStrap(strap: Strap(id: id, name: name, widthCm: widthCm, bg: light, createdAt: i), texture: tex)
        }
        return [
            strap("sample-leather", tr("sample.leather"), SampleTextures.leather(), 6, 1),
            strap("sample-tartan", tr("sample.tartan"), SampleTextures.tartan(), 5, 2),
            strap("sample-vintage", tr("sample.vintage"), SampleTextures.vintage(), 5, 3),
        ].compactMap { $0 }
    }
}

/// Hand-drawn strap patterns (no real products or logos).
enum SampleTextures {
    private static func rgba(_ r: Double, _ g: Double, _ b: Double, _ a: Double = 1) -> CGColor {
        CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: a)
    }

    private static func hex(_ n: Int, _ a: Double = 1) -> CGColor {
        rgba(Double(n >> 16), Double((n >> 8) & 255), Double(n & 255), a)
    }

    private static func finish(_ g: CGContext) -> PixelBuffer? {
        g.makeImage().flatMap { ImageBridge.pixelBuffer(from: $0) }
    }

    static func leather() -> PixelBuffer? {
        let w = 900, h = 150
        let g = PatternTiles.makeContext(w, h)
        g.setFillColor(hex(0x6a3f22))
        g.fill(CGRect(x: 0, y: 0, width: w, height: h))
        // Grain noise
        var r = PatternTiles.Rand(3)
        if let data = g.data {
            let d = data.assumingMemoryBound(to: UInt8.self)
            let stride = g.bytesPerRow
            for y in 0..<h {
                for x in 0..<w {
                    let n = (r.next() - 0.5) * 22
                    let o = y * stride + x * 4
                    d[o] = UInt8(max(0, min(255, Double(d[o]) + n)))
                    d[o + 1] = UInt8(max(0, min(255, Double(d[o + 1]) + n * 0.8)))
                    d[o + 2] = UInt8(max(0, min(255, Double(d[o + 2]) + n * 0.6)))
                }
            }
        }
        // Darker edges
        let edge = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [
            rgba(0, 0, 0, 0.35), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.35),
        ] as CFArray, locations: [0, 0.12, 0.88, 1])!
        g.drawLinearGradient(edge, start: .zero, end: CGPoint(x: 0, y: h), options: [])
        // Stitching
        g.setStrokeColor(hex(0xead7b4))
        g.setLineWidth(3)
        g.setLineDash(phase: 0, lengths: [10, 8])
        for y in [14, h - 14] {
            g.move(to: CGPoint(x: 0, y: y))
            g.addLine(to: CGPoint(x: w, y: y))
            g.strokePath()
        }
        return finish(g)
    }

    static func tartan() -> PixelBuffer? {
        let w = 300, h = 150
        let g = PatternTiles.makeContext(w, h)
        g.setFillColor(hex(0x1f4a34))
        g.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let bands: [(Int, Int, CGColor)] = [
            (0, 40, rgba(18, 28, 58, 0.75)),
            (60, 10, rgba(190, 40, 38, 0.85)),
            (96, 34, rgba(18, 28, 58, 0.75)),
            (140, 4, rgba(236, 206, 90, 0.9)),
        ]
        for (o, bw, col) in bands {
            g.setFillColor(col)
            var x = o
            while x < w {
                g.fill(CGRect(x: x, y: 0, width: bw, height: h))
                x += 150
            }
            g.fill(CGRect(x: 0, y: o, width: w, height: bw))
        }
        g.setAlpha(0.1)
        g.setStrokeColor(CGColor(gray: 0, alpha: 1))
        g.setLineWidth(1)
        var i = -h
        while i < w {
            g.move(to: CGPoint(x: i, y: 0))
            g.addLine(to: CGPoint(x: i + h, y: h))
            g.strokePath()
            i += 3
        }
        return finish(g)
    }

    static func vintage() -> PixelBuffer? {
        let w = 240, h = 120
        let g = PatternTiles.makeContext(w, h)
        g.setFillColor(hex(0xefe3c8))
        g.fill(CGRect(x: 0, y: 0, width: w, height: h))
        g.setFillColor(hex(0xb5482a))
        g.fill(CGRect(x: 0, y: 0, width: w, height: 12))
        g.fill(CGRect(x: 0, y: h - 12, width: w, height: 12))
        g.setFillColor(hex(0x2f7a78))
        g.fill(CGRect(x: 0, y: 12, width: w, height: 4))
        g.fill(CGRect(x: 0, y: h - 16, width: w, height: 4))
        let cy = Double(h) / 2
        for cx in [60.0, 180.0] {
            g.setFillColor(hex(0x2f7a78))
            g.move(to: CGPoint(x: cx - 46, y: cy))
            g.addLine(to: CGPoint(x: cx, y: cy - 36))
            g.addLine(to: CGPoint(x: cx + 46, y: cy))
            g.addLine(to: CGPoint(x: cx, y: cy + 36))
            g.closePath()
            g.fillPath()
            for k in 0..<4 {
                let a = Double(k) * Double.pi / 2
                g.setFillColor(hex(0xe39a2e))
                g.addPath(SceneRenderer.cgPath(.ellipse(center: Pt(cx + cos(a) * 13, cy + sin(a) * 13), rx: 11, ry: 6, rotation: a)))
                g.fillPath()
            }
            g.setFillColor(hex(0xb5482a))
            g.fillEllipse(in: CGRect(x: cx - 6, y: cy - 6, width: 12, height: 12))
        }
        g.setFillColor(hex(0xb5482a))
        for x in [0.0, 120.0, 240.0] {
            for dy in [-22.0, 0.0, 22.0] {
                g.fillEllipse(in: CGRect(x: x - 4, y: cy + dy - 4, width: 8, height: 8))
            }
        }
        return finish(g)
    }
}

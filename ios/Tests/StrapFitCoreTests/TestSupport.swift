import XCTest
@testable import StrapFitCore

/// Synthetic images for tests.
enum Synth {
    /// Plain background with optional filled shapes drawn by `paint` (x, y) -> color?
    static func image(_ w: Int, _ h: Int, bg: RGBA8 = RGBA8(240, 240, 235), paint: (Int, Int) -> RGBA8? = { _, _ in nil }) -> PixelBuffer {
        var img = PixelBuffer.blank(width: w, height: h, fill: bg)
        for y in 0..<h {
            for x in 0..<w {
                if let c = paint(x, y) { img.setPixel(x, y, c) }
            }
        }
        return img
    }

    /// Opaque rectangle `rw` x `rh` rotated by `deg` around its center, on a transparent canvas.
    static func rotatedRect(canvas w: Int, _ h: Int, rw: Double, rh: Double, deg: Double) -> PixelBuffer {
        var img = PixelBuffer.blank(width: w, height: h)
        let a = deg * Double.pi / 180
        let cx = Double(w) / 2, cy = Double(h) / 2
        for y in 0..<h {
            for x in 0..<w {
                let dx = Double(x) - cx, dy = Double(y) - cy
                let u = dx * cos(a) + dy * sin(a)
                let v = -dx * sin(a) + dy * cos(a)
                if abs(u) <= rw / 2 && abs(v) <= rh / 2 { img.setPixel(x, y, RGBA8(120, 60, 30, 255)) }
            }
        }
        return img
    }

    /// A horizontal guitar-like cutout: wide body on the left, thin neck on the right.
    static func guitarCutout() -> PixelBuffer {
        var img = PixelBuffer.blank(width: 400, height: 120)
        for y in 0..<120 {
            for x in 0..<400 {
                let body = x >= 10 && x < 210 && y >= 10 && y < 110
                let neck = x >= 210 && x < 390 && y >= 50 && y < 70
                if body || neck { img.setPixel(x, y, RGBA8(90, 40, 20, 255)) }
            }
        }
        return img
    }

    static func guitar(pinBottom: Pt = Pt(30, 60), pinTop: Pt = Pt(190, 20), mount: StrapMount = .pins) -> SceneGuitar {
        let cutout = guitarCutout()
        let axis = principalAxis(cutout)!
        let g = Guitar(id: "g1", name: "Test", kind: .electric, mount: mount, pinBottom: pinBottom, pinTop: pinTop,
                       lengthCm: 100, ambient: RGB(r: 200, g: 200, b: 200), axis: axis, createdAt: 0)
        return SceneGuitar(guitar: g, cutout: cutout)
    }
}

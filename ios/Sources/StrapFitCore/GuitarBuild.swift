// Port of src/guitar/build.ts and the pixel helpers it uses from src/lib/image.ts.
import Foundation

/// Bounding box of pixels whose alpha is above `threshold`.
public func alphaBounds(_ mask: PixelBuffer, threshold: UInt8 = 24) -> (x: Int, y: Int, w: Int, h: Int)? {
    var minX = mask.width, minY = mask.height, maxX = -1, maxY = -1
    for y in 0..<mask.height {
        let row = y * mask.width * 4
        for x in 0..<mask.width where mask.data[row + x * 4 + 3] > threshold {
            if x < minX { minX = x }
            if x > maxX { maxX = x }
            if y < minY { minY = y }
            if y > maxY { maxY = y }
        }
    }
    if maxX < 0 { return nil }
    return (minX, minY, maxX - minX + 1, maxY - minY + 1)
}

/// Photo x mask(alpha) = cut out guitar (same size as the photo). Mask alpha becomes the output alpha.
public func composeCutout(photo: PixelBuffer, mask: PixelBuffer) -> PixelBuffer {
    precondition(photo.width == mask.width && photo.height == mask.height, "photo and mask sizes differ")
    var out = photo
    for i in 0..<(photo.width * photo.height) {
        out.data[i * 4 + 3] = mask.data[i * 4 + 3]
    }
    return out
}

public struct CutoutResult: Sendable {
    public var cutout: PixelBuffer
    /// Top-left of the cutout inside the original photo.
    public var offset: Pt
    public var bounds: (x: Int, y: Int, w: Int, h: Int)
    public var axis: Axis
    public var ambient: RGB?
}

/// Crops to the cut region and measures the guitar.
public func buildCutout(photo: PixelBuffer, mask: PixelBuffer) -> CutoutResult? {
    guard let b = alphaBounds(mask) else { return nil }
    let pad = 4
    let x = max(0, b.x - pad), y = max(0, b.y - pad)
    let w = min(photo.width - x, b.w + pad * 2), h = min(photo.height - y, b.h + pad * 2)
    let full = composeCutout(photo: photo, mask: mask)
    guard let cutout = full.cropped(x: x, y: y, width: w, height: h), let axis = principalAxis(cutout) else { return nil }
    return CutoutResult(cutout: cutout, offset: Pt(Double(x), Double(y)), bounds: b, axis: axis, ambient: ambientColor(photo: photo, mask: mask))
}

/// Average color of the photo outside the guitar.
public func ambientColor(photo: PixelBuffer, mask: PixelBuffer) -> RGB? {
    var r = 0.0, g = 0.0, b = 0.0, n = 0.0
    for i in stride(from: 0, to: photo.width * photo.height, by: 7) {
        if mask.data[i * 4 + 3] > 16 { continue }
        r += Double(photo.data[i * 4])
        g += Double(photo.data[i * 4 + 1])
        b += Double(photo.data[i * 4 + 2])
        n += 1
    }
    return n > 0 ? RGB(r: r / n, g: g / n, b: b / n) : nil
}

public func makeGuitar(name: String, kind: GuitarKind, mount: StrapMount, cut: CutoutResult, pins: PinPair, lengthCm: Double,
                       id: String? = nil, src: GuitarSource? = nil, createdAt: Double? = nil) -> Guitar {
    func shift(_ p: Pt) -> Pt { Pt(p.x - cut.offset.x, p.y - cut.offset.y) }
    return Guitar(id: id ?? newId(), name: name, kind: kind, mount: mount,
                  pinBottom: shift(pins.bottom), pinTop: shift(pins.top), lengthCm: lengthCm,
                  ambient: cut.ambient, axis: cut.axis, src: src,
                  createdAt: createdAt ?? (Date().timeIntervalSince1970 * 1000).rounded())
}

/// Short random id (web: src/lib/id.ts).
public func newId() -> String { UUID().uuidString.lowercased() }

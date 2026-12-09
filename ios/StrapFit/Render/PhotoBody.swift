// Photo mannequin and its recolored shirt. Port of src/render/photoBody.ts.
import CoreGraphics
import Foundation
import StrapFitCore

/// Bundled mannequin images (webp is decoded by ImageIO, iOS 14+).
final class PhotoBodyAssets: @unchecked Sendable {
    struct Pair {
        let body: CGImage
        let shirtMask: CGImage
    }

    static let shared = PhotoBodyAssets()
    private var pairs: [Gender: Pair] = [:]
    private var shirts: [(key: String, image: CGImage)] = []
    private let maxShirts = 4
    private let lock = NSLock()

    private static func load(_ name: String, ext: String) -> CGImage? {
        guard let url = Bundle.main.url(forResource: name, withExtension: ext) else { return nil }
        return ImageBridge.decode(url: url)
    }

    func pair(_ g: Gender) -> Pair? {
        lock.lock()
        defer { lock.unlock() }
        if let p = pairs[g] { return p }
        guard let body = Self.load(g.rawValue, ext: "webp"), let mask = Self.load("\(g.rawValue)-shirt", ext: "webp") else { return nil }
        let p = Pair(body: body, shirtMask: mask)
        pairs[g] = p
        return p
    }

    /// False when the images are missing from the bundle.
    var isAvailable: Bool { pair(.male) != nil }

    /// Upper body with the shirt recolored, keeping the folds of the white shirt.
    func shirt(for gender: Gender, outfit o: Outfit) -> CGImage? {
        let key: String
        switch o {
        case .solid(let c): key = "\(gender.rawValue):\(c)"
        case .pattern(let p): key = "\(gender.rawValue):\(p.rawValue)"
        }
        lock.lock()
        if let hit = shirts.first(where: { $0.key == key }) {
            lock.unlock()
            return hit.image
        }
        lock.unlock()
        guard let p = pair(gender), let img = Self.makeShirt(gender, o, p) else { return nil }
        lock.lock()
        if shirts.count >= maxShirts { shirts.removeFirst() }
        shirts.append((key, img))
        lock.unlock()
        return img
    }

    private static func makeShirt(_ gender: Gender, _ o: Outfit, _ p: Pair) -> CGImage? {
        let M = PHOTO_BODY_SPECS[gender]!
        let w = p.body.width
        let h = Int(PHOTO_SHIRT_HEIGHT * PHOTO_BODY_RES)

        // Read the white shirt (light) and the shirt mask rows as premultiplied RGBA bytes.
        // The images are drawn top-aligned: crop the first `h` rows.
        func top(_ img: CGImage) -> [UInt8]? {
            guard let c = img.cropping(to: CGRect(x: 0, y: 0, width: w, height: min(h, img.height))) else { return nil }
            let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
            // Default CG space: origin bottom-left; draw so the crop sits at the top of the buffer.
            ctx.draw(c, in: CGRect(x: 0, y: h - c.height, width: w, height: c.height))
            guard let d = ctx.data else { return nil }
            return Array(UnsafeBufferPointer(start: d.assumingMemoryBound(to: UInt8.self), count: w * h * 4))
        }
        guard let light = top(p.body), let mask = top(p.shirtMask) else { return nil }

        // Cloth: color or tiled pattern at real-world scale.
        let pxPerCm = (M.height * PHOTO_BODY_RES) / M.cm
        let cloth = PatternTiles.makeContext(w, h)
        switch o {
        case .solid(let hex):
            cloth.setFillColor(PatternTiles.cg(Color(hex: hex) ?? Color(85, 85, 85)))
            cloth.fill(CGRect(x: 0, y: 0, width: w, height: h))
        case .pattern(let id):
            let tile = PatternTiles.tile(id)
            let side = (PATTERN_TILE_CM[id] ?? 10) * pxPerCm
            cloth.interpolationQuality = .high
            var y = 0.0
            while y < Double(h) {
                var x = 0.0
                while x < Double(w) {
                    drawImageFlipped(tile, in: CGRect(x: x, y: y, width: side, height: side), ctx: cloth)
                    x += side
                }
                y += side
            }
        }
        guard let cd = cloth.data else { return nil }
        let d = cd.assumingMemoryBound(to: UInt8.self)

        // CoreGraphics pads rows (bytesPerRow: 0 above), so `cloth` rows are not necessarily w * 4 bytes apart.
        let clothStride = cloth.bytesPerRow
        let lift = 34 * (1 - luminance(o))
        for i in stride(from: 0, to: w * h * 4, by: 4) {
            let o4 = (i / (w * 4)) * clothStride + (i % (w * 4))
            let k = Double(mask[i + 3]) / 255
            let s = min(1.04, Double(Int(light[i]) + Int(light[i + 1]) + Int(light[i + 2])) / 3 / 236)
            let m = pow(s, 1.7)
            let add = lift * max(0, s - 0.6)
            let alpha = light[i + 3]
            for j in 0..<3 {
                let v = Double(light[i + j]) * (1 - k) + (Double(d[o4 + j]) * m + add) * k
                d[o4 + j] = UInt8(max(0, min(Double(alpha), v)))
            }
            d[o4 + 3] = alpha
        }
        return cloth.makeImage()
    }
}

/// Draws `image` into `rect` of a y-down context (CGContext.draw assumes y-up and would flip it).
func drawImageFlipped(_ image: CGImage, in rect: CGRect, ctx: CGContext) {
    ctx.saveGState()
    ctx.translateBy(x: rect.minX, y: rect.maxY)
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: rect.width, height: rect.height))
    ctx.restoreGState()
}

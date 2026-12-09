// CGImage <-> StrapFitCore.PixelBuffer, photo loading and encoding. Port of src/lib/image.ts.
import CoreGraphics
import Foundation
import ImageIO
import StrapFitCore
import UniformTypeIdentifiers

enum ImageBridge {
    /// Longest side after loading a photo (config.ts MAX_PHOTO_PX).
    static let maxPhotoPx = 2048

    // MARK: Loading

    /// Opens photo data, applies the EXIF orientation and shrinks it so the long side is at most `maxPx`.
    static func loadPhoto(_ data: Data, maxPx: Int = maxPhotoPx) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any]
        let w = (props?[kCGImagePropertyPixelWidth] as? Int) ?? 0
        let h = (props?[kCGImagePropertyPixelHeight] as? Int) ?? 0
        let longSide = max(w, h)
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longSide > 0 ? min(maxPx, longSide) : maxPx,
        ]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary)
    }

    /// Opens a stored image (PNG/JPEG/WebP) as is.
    static func decode(_ data: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }

    static func decode(url: URL) -> CGImage? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }

    // MARK: CGImage <-> PixelBuffer

    /// Straight (non-premultiplied) RGBA, the form StrapFitCore expects.
    static func pixelBuffer(from image: CGImage) -> PixelBuffer? {
        let w = image.width, h = image.height
        guard w > 0, h > 0 else { return nil }
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        let ok = bytes.withUnsafeMutableBytes { raw -> Bool in
            guard let ctx = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
            else { return false }
            ctx.clear(CGRect(x: 0, y: 0, width: w, height: h))
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard ok else { return nil }
        // premultiplied -> straight
        for i in stride(from: 0, to: bytes.count, by: 4) {
            let a = Int(bytes[i + 3])
            if a == 0 || a == 255 { continue }
            bytes[i] = UInt8(min(255, (Int(bytes[i]) * 255 + a / 2) / a))
            bytes[i + 1] = UInt8(min(255, (Int(bytes[i + 1]) * 255 + a / 2) / a))
            bytes[i + 2] = UInt8(min(255, (Int(bytes[i + 2]) * 255 + a / 2) / a))
        }
        return PixelBuffer(width: w, height: h, data: bytes)
    }

    static func cgImage(from buf: PixelBuffer) -> CGImage? {
        guard buf.width > 0, buf.height > 0, let provider = CGDataProvider(data: Data(buf.data) as CFData) else { return nil }
        return CGImage(width: buf.width, height: buf.height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: buf.width * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!,
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    // MARK: Encoding

    static func pngData(_ image: CGImage) -> Data? { encode(image, type: UTType.png, quality: nil) }

    static func jpegData(_ image: CGImage, quality: Double = 0.92) -> Data? { encode(image, type: UTType.jpeg, quality: quality) }

    private static func encode(_ image: CGImage, type: UTType, quality: Double?) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { return nil }
        var props: [CFString: Any] = [:]
        if let quality { props[kCGImageDestinationLossyCompressionQuality] = quality }
        CGImageDestinationAddImage(dest, image, props as CFDictionary)
        return CGImageDestinationFinalize(dest) ? data as Data : nil
    }
}

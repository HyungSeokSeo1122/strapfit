// Background removal. Port of src/lib/bgRemoval.ts. Everything runs on device with the Vision framework,
// there is no model download. To use another tool, add another BackgroundRemover.
import CoreGraphics
import CoreVideo
import StrapFitCore
import Vision

/// Returns a mask the same size as `image`: white pixels whose alpha is the subject (the guitar).
protocol BackgroundRemover: Sendable {
    func mask(for image: CGImage) async throws -> CGImage
}

enum CutoutError: Error {
    case noSubject
    case unsupportedMask
    case imageCreationFailed
}

struct VisionBackgroundRemover: BackgroundRemover {
    func mask(for image: CGImage) async throws -> CGImage {
        let box = UncheckedSendable(image)
        return try await Task.detached(priority: .userInitiated) {
            try Self.run(box.value)
        }.value
    }

    private static func run(_ image: CGImage) throws -> CGImage {
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        try handler.perform([request])
        guard let obs = request.results?.first, !obs.allInstances.isEmpty else { throw CutoutError.noSubject }
        // Scaled to the input image size, all detected instances merged.
        let pixels = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
        return try whiteMask(from: pixels, width: image.width, height: image.height)
    }

    /// Converts the Vision mask (8-bit or float, one channel) into white + alpha.
    private static func whiteMask(from pb: CVPixelBuffer, width: Int, height: Int) throws -> CGImage {
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(pb) else { throw CutoutError.unsupportedMask }
        let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb)
        let stride = CVPixelBufferGetBytesPerRow(pb)
        let format = CVPixelBufferGetPixelFormatType(pb)
        var out = PixelBuffer.blank(width: w, height: h, fill: RGBA8(255, 255, 255, 0))
        for y in 0..<h {
            let row = base.advanced(by: y * stride)
            for x in 0..<w {
                let a: UInt8
                switch format {
                case kCVPixelFormatType_OneComponent8:
                    a = row.load(fromByteOffset: x, as: UInt8.self)
                case kCVPixelFormatType_OneComponent32Float:
                    let v = row.load(fromByteOffset: x * 4, as: Float.self)
                    a = UInt8(max(0, min(255, (v * 255).rounded())))
                case kCVPixelFormatType_OneComponent16Half:
                    let v = Float(row.load(fromByteOffset: x * 2, as: Float16.self))
                    a = UInt8(max(0, min(255, (v * 255).rounded())))
                default:
                    throw CutoutError.unsupportedMask
                }
                out.data[(y * w + x) * 4 + 3] = a
            }
        }
        if w != width || h != height { out = out.resized(width: width, height: height) }
        guard let cg = ImageBridge.cgImage(from: out) else { throw CutoutError.imageCreationFailed }
        return cg
    }
}

/// For SwiftUI previews and tests: keeps the whole photo.
struct StubBackgroundRemover: BackgroundRemover {
    func mask(for image: CGImage) async throws -> CGImage {
        let white = PixelBuffer.blank(width: image.width, height: image.height, fill: RGBA8(255, 255, 255, 255))
        guard let cg = ImageBridge.cgImage(from: white) else { throw CutoutError.imageCreationFailed }
        return cg
    }
}

/// Lets a non-Sendable value cross into a detached task. Only use for values that are not mutated afterwards.
struct UncheckedSendable<T>: @unchecked Sendable {
    let value: T
    init(_ value: T) { self.value = value }
}

// SwiftUI front end for SceneRenderer.
import SwiftUI
import UIKit
import StrapFitCore

/// Everything needed to draw one frame, kept together so screens can build it once and reuse it.
struct SceneFrame {
    var plan: ScenePlan
    var camera: Camera
    var assets: SceneAssets
}

/// Builds the plan, camera and CGImages for `options` at a given pixel size.
func makeSceneFrame(_ options: SceneOptions, size: CGSize, cutout: CGImage?, strip: CGImage? = nil) -> SceneFrame {
    var options = options
    // Missing mannequin assets: fall back to the vector body, like the web version when image loading fails.
    if options.usePhotoBody && !SceneRenderer.shared.hasPhotoBody { options.usePhotoBody = false }
    let cam = fitCamera(options, width: Double(size.width), height: Double(size.height))
    let plan = makeScenePlan(options, worldPerPx: 1 / max(cam.scale, 0.0001))
    let stripImage = strip ?? StripImageCache.shared.image(for: plan)
    return SceneFrame(plan: plan, camera: cam, assets: SceneAssets(cutout: cutout, strip: stripImage))
}

/// Keeps the last few strip CGImages, keyed by `Strip.signature`, so slider ticks and body updates that
/// do not change the strap do not copy the whole strip again.
final class StripImageCache: @unchecked Sendable {
    static let shared = StripImageCache()
    private let lock = NSLock()
    private var entries: [(Int, CGImage)] = []

    func image(for plan: ScenePlan) -> CGImage? {
        guard let sig = plan.strip?.signature else { return nil }
        lock.lock()
        if let hit = entries.first(where: { $0.0 == sig }) {
            lock.unlock()
            return hit.1
        }
        lock.unlock()
        guard let img = plan.stripImage() else { return nil }
        lock.lock()
        entries.append((sig, img))
        if entries.count > 4 { entries.removeFirst() }
        lock.unlock()
        return img
    }
}

/// Live scene. `options` is rebuilt whenever the view size changes. Pass a cached strip image to avoid
/// rebuilding it every frame (it depends only on strap, length, lighting).
struct SceneView: View {
    var options: SceneOptions
    var cutout: CGImage?
    var strip: CGImage?

    var body: some View {
        GeometryReader { geo in
            let frame = makeSceneFrame(options, size: geo.size, cutout: cutout, strip: strip)
            Canvas(rendersAsynchronously: false) { gc, _ in
                gc.withCGContext { cg in
                    SceneRenderer.shared.draw(frame.plan, camera: frame.camera, in: cg, assets: frame.assets)
                }
            }
        }
    }
}

extension SceneFrame {
    /// Renders the frame into an image of `size` points at scale 1 (pixels = points).
    func render(size: CGSize, background: UIColor? = nil) -> UIImage {
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = background != nil
        return UIGraphicsImageRenderer(size: size, format: fmt).image { r in
            if let background {
                background.setFill()
                r.cgContext.fill(CGRect(origin: .zero, size: size))
            }
            SceneRenderer.shared.draw(plan, camera: camera, in: r.cgContext, assets: assets)
        }
    }
}

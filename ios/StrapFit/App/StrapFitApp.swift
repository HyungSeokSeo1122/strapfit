// App entry. FEAT-003 replaces the placeholder content with the real screens.
import SwiftUI
import StrapFitCore

@main
struct StrapFitApp: App {
    var body: some Scene {
        WindowGroup {
            RootPlaceholder()
        }
    }
}

/// Shows the sample guitar on the mannequin so the service layer can be checked on a device.
private struct RootPlaceholder: View {
    @AppStorage(Settings.key) private var settings = Settings.default
    @State private var options = SceneOptions()
    @State private var cutout: CGImage?

    var body: some View {
        SceneView(options: options, cutout: cutout)
            .background(SwiftUI.Color(red: 0x1c / 255, green: 0x1b / 255, blue: 0x1a / 255))
            .task {
                guard let g = Samples.guitars().first else { return }
                let s = Samples.straps().first
                options = SceneOptions(guitar: SceneGuitar(guitar: g.guitar, cutout: g.cutout), strap: s?.strap, strapTexture: s?.texture,
                                       gender: settings.gender, heightCm: settings.heightCm, leftHanded: settings.leftHanded,
                                       outfit: settings.outfit)
                cutout = ImageBridge.cgImage(from: g.cutout)
            }
    }
}

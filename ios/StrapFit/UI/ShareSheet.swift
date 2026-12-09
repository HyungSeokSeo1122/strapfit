// UIActivityViewController wrapper (share sheet for images and backup files).
import SwiftUI
import UIKit

struct ShareSheet: UIViewControllerRepresentable {
    var items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

/// Saves an image to the Photos library (needs NSPhotoLibraryAddUsageDescription).
final class PhotoSaver: NSObject {
    private let done: (Bool) -> Void

    init(done: @escaping (Bool) -> Void) { self.done = done }

    func save(_ image: UIImage) {
        UIImageWriteToSavedPhotosAlbum(image, self, #selector(finished(_:error:context:)), nil)
    }

    @objc private func finished(_ image: UIImage, error: NSError?, context: UnsafeRawPointer) {
        done(error == nil)
    }
}

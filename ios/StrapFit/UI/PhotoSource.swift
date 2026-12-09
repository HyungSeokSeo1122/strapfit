// Photo library picker + camera, used by guitar and strap import.
import PhotosUI
import SwiftUI
import UIKit

/// UIImagePickerController wrapper for the camera. Returns JPEG data.
struct CameraPicker: UIViewControllerRepresentable {
    var onPick: (Data) -> Void
    var onCancel: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPick: onPick, onCancel: onCancel) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let vc = UIImagePickerController()
        vc.sourceType = .camera
        vc.delegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onPick: (Data) -> Void
        let onCancel: () -> Void

        init(onPick: @escaping (Data) -> Void, onCancel: @escaping () -> Void) {
            self.onPick = onPick
            self.onCancel = onCancel
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage, let data = img.jpegData(compressionQuality: 0.95) {
                onPick(data)
            } else {
                onCancel()
            }
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onCancel() }
    }
}

/// Two buttons: choose from the photo library, or (guitar photos) take one with the camera.
struct PhotoSourceButtons: View {
    var pickTitle: String
    var allowCamera: Bool
    var onData: (Data) -> Void
    var onError: () -> Void

    @State private var item: PhotosPickerItem?
    @State private var showCamera = false

    var body: some View {
        VStack(spacing: 10) {
            PhotosPicker(selection: $item, matching: .images, photoLibrary: .shared()) {
                Label(pickTitle, systemImage: "photo.on.rectangle")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Theme.bg)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(Theme.accent, in: RoundedRectangle(cornerRadius: 14))
            }
            if allowCamera && UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button {
                    showCamera = true
                } label: {
                    Label(tx("photo.camera"), systemImage: "camera").frame(maxWidth: .infinity)
                }
                .buttonStyle(SecondaryButtonStyle())
            }
        }
        .onChange(of: item) { _, new in
            guard let new else { return }
            Task {
                if let data = try? await new.loadTransferable(type: Data.self) {
                    onData(data)
                } else {
                    onError()
                }
                item = nil
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker(onPick: { data in
                showCamera = false
                onData(data)
            }, onCancel: { showCamera = false })
            .ignoresSafeArea()
        }
    }
}

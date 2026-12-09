// "Make image" sheet: preview, options, save to Photos and share. Port of src/ui/ShotSheet.tsx.
import SwiftUI

struct ShotSheet: View {
    var cells: [ShotCell]
    @Binding var options: ShotOptions
    var onClose: () -> Void

    @State private var image: UIImage?
    @State private var fileURL: URL?
    @State private var showShare = false
    @State private var message: String?
    @State private var saver: PhotoSaver?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if let image {
                        Image(uiImage: image).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 10))
                            .accessibilityLabel(tr("shot.previewAlt"))
                    } else {
                        ProgressView().frame(height: 200)
                    }
                    Toggle(tr("shot.showInfo"), isOn: $options.showInfo)
                    Toggle(tr("shot.showAppName"), isOn: $options.showAppName)
                    HStack {
                        Button { saveToPhotos() } label: { Label(tx("shot.saveToPhotos"), systemImage: "square.and.arrow.down").frame(maxWidth: .infinity) }
                            .buttonStyle(SecondaryButtonStyle())
                        Button { showShare = true } label: { Label(tr("shot.share"), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity) }
                            .buttonStyle(SecondaryButtonStyle())
                            .disabled(fileURL == nil)
                    }
                    if let message { Text(message).font(.footnote).foregroundStyle(Theme.muted) }
                }
                .padding(20)
            }
            .background(Theme.bg)
            .foregroundStyle(Theme.text)
            .navigationTitle(tr("shot.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button(tr("common.close"), action: onClose) } }
        }
        .task(id: "\(options.showInfo)-\(options.showAppName)") { compose() }
        .sheet(isPresented: $showShare) {
            if let fileURL { ShareSheet(items: [fileURL]).presentationDetents([.medium, .large]) }
        }
    }

    private func compose() {
        let img = Snapshot.compose(cells, options: options)
        image = img
        if let data = img.jpegData(compressionQuality: 0.92) {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(Snapshot.filename())
            try? data.write(to: url, options: .atomic)
            fileURL = url
        }
    }

    private func saveToPhotos() {
        guard let image else { return }
        let s = PhotoSaver { ok in message = ok ? tx("shot.savedToPhotos") : tx("shot.saveFailed") }
        saver = s
        s.save(image)
    }
}

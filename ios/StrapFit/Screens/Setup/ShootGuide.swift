// Photo tips with a good example. Port of src/ui/ShootGuide.tsx.
import SwiftUI

struct ShootGuide: View {
    var onClose: () -> Void

    private var example: UIImage? {
        Bundle.main.url(forResource: "guide-good", withExtension: "webp").flatMap { try? Data(contentsOf: $0) }.flatMap(UIImage.init(data:))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(key: "guide.title").font(.title3.bold())
                if let example {
                    VStack(alignment: .leading, spacing: 6) {
                        Image(uiImage: example).resizable().scaledToFit().frame(maxHeight: 260).clipShape(RoundedRectangle(cornerRadius: 12))
                        Text(key: "guide.good").font(.caption).foregroundStyle(Theme.muted)
                    }
                }
                ForEach(0..<6, id: \.self) { i in
                    Label(tr("guide.tips.\(i)"), systemImage: "checkmark.circle")
                        .font(.subheadline)
                        .labelStyle(TipLabelStyle())
                }
                Button(action: onClose) { Text(key: "guide.ok") }
                    .buttonStyle(PrimaryButtonStyle())
            }
            .padding(20)
        }
        .background(Theme.bg)
        .foregroundStyle(Theme.text)
    }
}

private struct TipLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .top, spacing: 10) {
            configuration.icon.foregroundStyle(Theme.accent)
            configuration.title.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// Strap registration: import, crop, fill style, notes. Port of src/screens/strap/StrapFlow.tsx.
import SwiftUI
import StrapFitCore

struct StrapFlow: View {
    @EnvironmentObject private var model: AppModel
    var editId: String?

    enum Step: Int, CaseIterable { case pick, crop, style, memo }
    private enum Load { case idle, loading, error }
    private enum Saving: Equatable { case idle, saving, error(String) }

    @State private var step: Step = .pick
    @State private var source: PixelBuffer?
    @State private var sourceImage: CGImage?
    @State private var sourceJPEG: Data?
    @State private var load: Load = .idle
    @State private var quad: [Pt]?
    @State private var path: TracedPath?
    @State private var texture: PixelBuffer?
    @State private var textureImage: CGImage?
    @State private var mode: FillMode = .tile
    @State private var widthCm: Double = 5
    @State private var name = ""
    @State private var price = ""
    @State private var url = ""
    @State private var saving: Saving = .idle
    @State private var strapId = newId()
    @State private var initial: Strap?
    @State private var more: (n: Int, last: String)?
    @State private var baseCount = 0
    @State private var cropKey = 0

    private var editing: Bool { editId != nil }
    private var first: Int { editing ? 1 : 0 }
    private var tips: Bool { !Flag.isSet(.strapTipsDone) }

    var body: some View {
        VStack(spacing: 8) {
            TopBar(title: tr(editing ? "strap.editTitle" : "strap.title"),
                   meta: tr("setup.stepOf", step.rawValue + 1 - first, Step.allCases.count - first), onBack: back)
            content
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.text)
        .task { await start() }
    }

    @ViewBuilder private var content: some View {
        switch step {
        case .pick: pickStep
        case .crop:
            if let source, let sourceImage {
                CropStep(source: source, sourceImage: sourceImage, quad: $quad, path: $path,
                         notice: more.map { tr("strap.crop.again", $0.last) }, onNext: toStyle)
                    .id(cropKey)
                if tips { TipLine(text: tr("tips.crop")).padding(.horizontal, 16) }
            } else {
                Spacer()
                ProgressView(tr("common.loading"))
                Spacer()
            }
        case .style: styleStep
        case .memo: memoStep
        }
    }

    // MARK: Steps

    private var pickStep: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text(key: "strap.import.heading").font(.title3.bold())
                Text(key: "strap.import.guide").font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                if load == .loading {
                    ProgressView(tr("common.loading"))
                } else {
                    PhotoSourceButtons(pickTitle: tr("strap.import.pick"), allowCamera: false, onData: open) { load = .error }
                }
                if load == .error { ErrorText(text: tr("strap.import.error")) }
                if tips { TipLine(text: tr("tips.import")) }
            }
            .padding(20)
        }
    }

    private var styleStep: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(key: "strap.style.heading").font(.title3.bold())
                if let textureImage {
                    Image(decorative: textureImage, scale: 1)
                        .resizable().scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: 120)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                ChoiceCard(title: tr("strap.style.repeat"), hint: tr("strap.style.repeatHint"), on: mode == .tile) { mode = .tile }
                ChoiceCard(title: tr("strap.style.stretch"), hint: tr("strap.style.stretchHint"), on: mode == .stretch) { mode = .stretch }
                if tips { TipLine(text: tr("tips.style")) }
                Button { step = .memo } label: { Text(key: "common.next") }.buttonStyle(PrimaryButtonStyle())
            }
            .padding(20)
        }
    }

    private var memoStep: some View {
        let defaultName = tr("strap.memo.defaultName", baseCount + (more?.n ?? 0) + (editing ? 0 : 1))
        return ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(key: "strap.memo.heading").font(.title3.bold())
                field("strap.memo.name") {
                    TextField(tr("strap.memo.namePlaceholder"), text: $name).textFieldStyle(.roundedBorder)
                }
                field("strap.memo.price") {
                    TextField(tr("strap.memo.pricePlaceholder"), text: $price).textFieldStyle(.roundedBorder)
                }
                field("strap.memo.url") {
                    TextField(tr("strap.memo.urlPlaceholder"), text: $url)
                        .textFieldStyle(.roundedBorder)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                field("strap.memo.width") {
                    Picker("", selection: $widthCm) {
                        ForEach(STRAP_WIDTHS, id: \.self) { w in
                            Text("\(w.formatted())\(tr("common.cm"))").tag(w)
                        }
                    }
                    .pickerStyle(.segmented)
                }
                Button { Task { await save(more: false, defaultName: defaultName) } } label: {
                    Text(saving == .saving ? tr("common.saving") : tr(editing ? "strap.memo.saveEdit" : "strap.memo.save"))
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(saving == .saving)
                if !editing {
                    Button { Task { await save(more: true, defaultName: defaultName) } } label: {
                        Text(key: "strap.memo.saveMore").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(saving == .saving)
                }
                if case .error(let c) = saving { ErrorText(text: "\(tr("library.saveError")) (\(c))") }
                if tips { TipLine(text: tr("tips.memo")) }
            }
            .padding(20)
        }
    }

    private func field<C: View>(_ key: String, @ViewBuilder _ c: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(key: key).font(.caption).foregroundStyle(Theme.muted)
            c()
        }
    }

    // MARK: Logic

    private func start() async {
        baseCount = model.straps.count
        guard let id = editId, source == nil else { return }
        guard let ls = await Library.shared.loadStrap(id: id), let f = await Library.shared.strapFiles(id: id),
              let cg = ImageBridge.decode(f.source), let buf = ImageBridge.pixelBuffer(from: cg) else {
            model.flow = nil
            return
        }
        let s = ls.strap
        initial = s
        strapId = s.id
        name = s.name
        price = s.price
        url = s.url
        widthCm = s.widthCm
        mode = s.mode
        quad = s.path == nil && !s.quad.isEmpty ? s.quad : nil
        path = s.path
        texture = ls.texture
        sourceImage = cg
        source = buf
        sourceJPEG = f.source
        step = .crop
    }

    private func open(_ data: Data) {
        load = .loading
        Task {
            let box = await Task.detached(priority: .userInitiated) { UncheckedSendable(ImageBridge.loadPhoto(data, maxPx: 2400)) }.value
            guard let cg = box.value, let buf = ImageBridge.pixelBuffer(from: cg) else {
                load = .error
                return
            }
            sourceImage = cg
            source = buf
            sourceJPEG = nil
            quad = nil
            path = nil
            load = .idle
            step = .crop
        }
    }

    private func back() {
        if step.rawValue <= first {
            model.flow = nil
        } else if let prev = Step(rawValue: step.rawValue - 1) {
            step = prev
        }
    }

    private func toStyle() {
        guard let source else { return }
        let tex: PixelBuffer
        if let path {
            tex = warpPath(source, pts: path.pts, width: path.width)
        } else if let quad {
            tex = warpQuad(source, quad: quad)
        } else {
            return
        }
        texture = tex
        textureImage = ImageBridge.cgImage(from: tex)
        step = .style
    }

    private func save(more again: Bool, defaultName: String) async {
        guard let source, let sourceImage, let texture, let textureCG = ImageBridge.cgImage(from: texture) else { return }
        saving = .saving
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        let strap = Strap(id: strapId, name: trimmed.isEmpty ? defaultName : trimmed, price: price.trimmingCharacters(in: .whitespaces),
                          url: safeUrl(url), widthCm: widthCm, mode: mode, quad: path == nil ? (quad ?? []) : [], path: path,
                          bg: initial?.bg ?? borderColor(source), createdAt: initial?.createdAt ?? (Date().timeIntervalSince1970 * 1000).rounded())
        do {
            guard let tex = ImageBridge.jpegData(textureCG, quality: 0.92),
                  let src = sourceJPEG ?? ImageBridge.jpegData(sourceImage, quality: 0.92) else { throw LibraryError.encodeFailed }
            try await Library.shared.saveStrap(strap, texture: tex, source: src)
            saving = .idle
            model.strapSaved(LoadedStrap(strap: strap, texture: texture), select: !again)
            if again {
                // Same photo, next strap: stay in the flow and go back to the crop step.
                let n = (more?.n ?? 0) + 1
                more = (n, strap.name)
                strapId = newId()
                quad = nil
                path = nil
                self.texture = nil
                textureImage = nil
                name = ""
                price = ""
                url = ""
                sourceJPEG = src
                cropKey += 1
                step = .crop
                model.show(tr("strap.crop.again", strap.name))
            } else {
                model.flow = nil
            }
        } catch {
            saving = .error(String(describing: type(of: error)))
        }
    }
}

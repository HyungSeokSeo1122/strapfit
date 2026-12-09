// Guitar registration: photo, kind, cutout, pins, size, name. Port of src/screens/setup/SetupFlow.tsx.
import SwiftUI
import StrapFitCore

struct SetupFlow: View {
    @EnvironmentObject private var model: AppModel
    var editId: String?
    var pinsOnly = false

    enum Step: Int, CaseIterable { case photo, kind, cutout, pins, size, name }
    private enum PhotoState { case idle, loading, error }
    private enum Saving: Equatable { case idle, saving, error(String) }

    @State private var step: Step = .photo
    @State private var kind: GuitarKind?
    @State private var mount: StrapMount = .pins
    @State private var name = ""
    @State private var lengthCm: Double = 100
    @State private var pins = PinSet(bottom: nil, top: nil)
    @State private var photoImage: CGImage?
    @State private var editor: MaskEditor?
    @State private var cut: CutoutResult?
    @State private var photoState: PhotoState = .idle
    @State private var saving: Saving = .idle
    @State private var showGuide = false
    @State private var draftId = newId()
    @State private var createdAt: Double?
    @State private var loadingEdit = false
    /// Raw text of the length field. Kept locally so multi-digit entry such as "105" is not reset between keystrokes.
    @State private var lengthText = ""
    @State private var snapCache = SnapGuitarCache()
    @State private var sizeGuitar: SceneGuitar?
    @State private var sizeCutout: CGImage?

    private var editing: Bool { editId != nil }
    private var onlyPins: Bool { editing && pinsOnly }
    private var first: Int { editing ? 1 : 0 }
    private var tips: Bool { !Flag.isSet(.guitarTipsDone) }

    var body: some View {
        VStack(spacing: 8) {
            TopBar(title: tr(onlyPins ? "setup.pinsEditTitle" : editing ? "setup.editTitle" : "setup.title"),
                   meta: onlyPins ? nil : tr("setup.stepOf", step.rawValue + 1 - first, Step.allCases.count - first),
                   onBack: back)
            if loadingEdit {
                Spacer()
                ProgressView(tr("common.loading"))
                Spacer()
            } else {
                content
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.text)
        .task { await loadForEdit() }
        .sheet(isPresented: $showGuide) {
            ShootGuide { showGuide = false }.presentationDetents([.large])
        }
    }

    @ViewBuilder private var content: some View {
        switch step {
        case .photo: photoStep
        case .kind: kindStep
        case .cutout:
            if let editor, let photoImage {
                CutoutStep(editor: editor, photoImage: photoImage) {
                    cut = buildCutout(photo: editor.photo, mask: editor.maskBuffer())
                    if cut == nil { model.show(tr("setup.cutout.error"), error: true); return }
                    step = .pins
                }
                if tips { TipLine(text: tr("tips.cutout")).padding(.horizontal, 16) }
            }
        case .pins:
            if let cut {
                PinsStep(cutout: cut.cutout, mount: mount, pins: cutPins, snappedTop: snappedTop,
                         nextLabel: onlyPins ? tr(saving == .saving ? "common.saving" : "setup.name.saveEdit") : nil,
                         busy: saving == .saving,
                         error: onlyPins ? savingError : nil) {
                    if onlyPins { Task { await save() } } else { prepareSize(); step = .size }
                }
                if tips { TipLine(text: tr("tips.pins")).padding(.horizontal, 16) }
            }
        case .size: sizeStep
        case .name: nameStep
        }
    }

    private var savingError: String? {
        if case .error(let c) = saving { return "\(tr("library.saveError")) (\(c))" }
        return nil
    }

    // MARK: Steps

    private var photoStep: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text(key: "setup.photo.heading").font(.title3.bold())
                Text(key: "setup.photo.hint").font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                if photoState == .loading {
                    ProgressView(tr("setup.photo.loading"))
                } else {
                    PhotoSourceButtons(pickTitle: tr("setup.photo.pick"), allowCamera: true, onData: pick) { photoState = .error }
                }
                if photoState == .error { ErrorText(text: tr("setup.photo.error")) }
                Button { showGuide = true } label: { Text(key: "guide.reopen") }.buttonStyle(SecondaryButtonStyle())
            }
            .padding(20)
        }
        .onAppear {
            if !Flag.isSet(.shootGuideShown), !editing {
                Flag.set(.shootGuideShown)
                showGuide = true
            }
        }
    }

    private var kindStep: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(key: "setup.kind.heading").font(.title3.bold())
                ForEach(GuitarKind.allCases, id: \.self) { k in
                    ChoiceCard(title: tr("setup.kind.\(k.rawValue)"), hint: nil, on: kind == k) { chooseKind(k) }
                }
                if kind == .acoustic {
                    Text(key: "setup.kind.mountHeading").font(.headline).padding(.top, 8)
                    ChoiceCard(title: tr("setup.kind.mountPins"), hint: tr("setup.kind.mountPinsHint"), on: mount == .pins) { mount = .pins }
                    ChoiceCard(title: tr("setup.kind.mountHeadstock"), hint: tr("setup.kind.mountHeadstockHint"), on: mount == .headstock) { mount = .headstock }
                    Button { step = .cutout } label: { Text(key: "common.next") }.buttonStyle(PrimaryButtonStyle())
                }
                if tips { TipLine(text: tr("tips.kind")) }
            }
            .padding(20)
        }
    }

    private var sizeStep: some View {
        let def = (kind ?? .electric).defaultLengthCm
        return VStack(spacing: 10) {
            Text(key: "setup.size.heading").font(.title3.bold())
            Text(key: "setup.size.hint").font(.footnote).foregroundStyle(Theme.muted)
            if let g = sizeGuitar {
                SceneView(options: SceneOptions(guitar: g, gender: model.cur.gender, heightCm: model.cur.heightCm,
                                                leftHanded: model.cur.leftHanded, outfit: model.cur.outfit),
                          cutout: sizeCutout)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
            } else {
                Spacer()
            }
            VStack(spacing: 8) {
                HStack {
                    Text("\(tr("setup.size.length")) \(Int(lengthCm))\(tr("common.cm"))").font(.subheadline)
                    Slider(value: Binding(get: { lengthCm }, set: { lengthCm = $0.rounded(); prepareSize() }), in: (def - 15)...(def + 15), step: 1)
                }
                HStack {
                    Text(key: "setup.size.inputLabel").font(.caption).foregroundStyle(Theme.muted)
                    TextField(String(Int(def)), text: $lengthText)
                    .onSubmit { commitLengthText() }
                    .onChange(of: lengthText) { _, _ in commitLengthText() }
                    .keyboardType(.decimalPad)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 80)
                }
                Button { step = .name } label: { Text(key: "common.next") }.buttonStyle(PrimaryButtonStyle())
                if tips { TipLine(text: tr("tips.size")) }
            }
            .padding(.horizontal, 16)
        }
    }

    private var nameStep: some View {
        let k = kind ?? .electric
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(key: "setup.name.heading").font(.title3.bold())
                TextField(tr("setup.name.defaultName.\(k.rawValue)"), text: $name)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: name) { _, v in if v.count > 30 { name = String(v.prefix(30)) } }
                Button { Task { await save() } } label: {
                    Text(saving == .saving ? tr("common.saving") : tr(editing ? "setup.name.saveEdit" : "setup.name.save"))
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(saving == .saving)
                if let e = savingError { ErrorText(text: e) }
            }
            .padding(20)
        }
    }

    // MARK: Logic

    /// Pins in cutout coordinates (the PinsStep works on the cropped cutout).
    private var cutPins: Binding<PinSet> {
        Binding(
            get: {
                guard let cut else { return pins }
                func shift(_ p: Pt?) -> Pt? { p.map { Pt($0.x - cut.offset.x, $0.y - cut.offset.y) } }
                return PinSet(bottom: shift(pins.bottom), top: shift(pins.top))
            },
            set: { new in
                guard let cut else { return }
                func shift(_ p: Pt?) -> Pt? { p.map { Pt($0.x + cut.offset.x, $0.y + cut.offset.y) } }
                pins = PinSet(bottom: shift(new.bottom), top: shift(new.top))
            })
    }

    private func draftGuitar() -> Guitar? {
        guard let cut, let kind, let b = pins.bottom, let t = pins.top else { return nil }
        return makeGuitar(name: name, kind: kind, mount: mount, cut: cut, pins: PinPair(bottom: b, top: t), lengthCm: lengthCm,
                          id: editId ?? draftId, src: GuitarSource(pins: PinPair(bottom: b, top: t)), createdAt: createdAt)
    }

    /// Where the top pin snaps to inside the guitar.
    private var snappedTop: Pt? {
        guard mount == .pins, let cut, let g = draftGuitar() else { return nil }
        return snapCache.guitar(for: g, cutout: cut.cutout).snapInside(g.pinTop)
    }

    private func commitLengthText() {
        if let v = Double(lengthText), v >= 60, v <= 140, v.rounded() != lengthCm {
            lengthCm = v.rounded()
            prepareSize()
        }
    }

    private func prepareSize() {
        guard let cut, let g = draftGuitar() else { return }
        sizeGuitar = SceneGuitar(guitar: g, cutout: cut.cutout)
        if sizeCutout == nil { sizeCutout = ImageBridge.cgImage(from: cut.cutout) }
    }

    private func back() {
        if onlyPins || step.rawValue <= first {
            model.flow = nil
        } else if let prev = Step(rawValue: step.rawValue - 1) {
            // The mount choice screen is part of the kind step; non-acoustic kinds skip straight on.
            step = prev
        }
    }

    private func chooseKind(_ k: GuitarKind) {
        if k != kind { lengthCm = k.defaultLengthCm }
        kind = k
        if k != .acoustic {
            mount = .pins
            step = .cutout
        }
    }

    private func pick(_ data: Data) {
        photoState = .loading
        Task {
            let box = await Task.detached(priority: .userInitiated) { UncheckedSendable(ImageBridge.loadPhoto(data)) }.value
            guard let cg = box.value, let buf = ImageBridge.pixelBuffer(from: cg) else {
                photoState = .error
                return
            }
            photoImage = cg
            editor = MaskEditor(photo: buf)
            pins = PinSet(bottom: nil, top: nil)
            cut = nil
            photoState = .idle
            step = .kind
        }
    }

    private func loadForEdit() async {
        guard let id = editId, editor == nil else { return }
        loadingEdit = true
        defer { loadingEdit = false }
        guard let rec = await Library.shared.guitarRecord(id: id), let files = await Library.shared.guitarFiles(id: id),
              let cg = ImageBridge.decode(files.photo), let buf = ImageBridge.pixelBuffer(from: cg),
              let maskCG = ImageBridge.decode(files.mask), let maskBuf = ImageBridge.pixelBuffer(from: maskCG) else {
            model.flow = nil
            return
        }
        kind = rec.kind
        mount = rec.mount
        name = rec.name
        lengthCm = rec.lengthCm
        createdAt = rec.createdAt
        pins = PinSet(bottom: rec.pins.bottom, top: rec.pins.top)
        photoImage = cg
        let ed = MaskEditor(photo: buf)
        ed.setMask(from: maskBuf)
        editor = ed
        if pinsOnly {
            cut = buildCutout(photo: buf, mask: ed.maskBuffer())
            step = cut == nil ? .kind : .pins
        } else {
            step = .kind
        }
    }

    private func save() async {
        guard let editor, let photoImage, let kind, let b = pins.bottom, let t = pins.top, let cut else { return }
        saving = .saving
        let pair = PinPair(bottom: b, top: t)
        let finalName = name.trimmingCharacters(in: .whitespaces)
        let guitar = makeGuitar(name: finalName.isEmpty ? tr("setup.name.defaultName.\(kind.rawValue)") : finalName, kind: kind,
                                mount: mount, cut: cut, pins: pair, lengthCm: lengthCm, id: editId ?? draftId,
                                src: GuitarSource(pins: pair), createdAt: createdAt)
        do {
            guard let photo = ImageBridge.jpegData(photoImage, quality: 0.9),
                  let maskImage = ImageBridge.cgImage(from: editor.maskBuffer()),
                  let mask = ImageBridge.pngData(maskImage) else { throw LibraryError.encodeFailed }
            try await Library.shared.saveGuitar(guitar, photo: photo, mask: mask)
            saving = .idle
            model.guitarSaved(LoadedGuitar(guitar: guitar, cutout: cut.cutout))
        } catch {
            saving = .error(String(describing: type(of: error)))
        }
    }
}

/// Snapping only needs the cutout and its axis, not the pins, so one `SceneGuitar` (which scans the whole cutout
/// when created) is reused while a pin is dragged. A new one is built when the cutout or axis changes.
final class SnapGuitarCache {
    private var cached: SceneGuitar?
    private var key = ""

    func guitar(for g: Guitar, cutout: PixelBuffer) -> SceneGuitar {
        let a = g.axis
        let k = "\(cutout.width)x\(cutout.height)|\(a.center.x),\(a.center.y),\(a.dir.x),\(a.dir.y),\(a.minP),\(a.lengthPx)"
        if let cached, k == key { return cached }
        let sg = SceneGuitar(guitar: g, cutout: cutout)
        cached = sg
        key = k
        return sg
    }
}

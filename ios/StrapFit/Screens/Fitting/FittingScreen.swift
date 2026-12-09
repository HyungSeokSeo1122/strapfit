// Fitting (main) screen with compare modes. Port of src/screens/Fitting.tsx and the home screen in src/app.tsx.
import SwiftUI
import UniformTypeIdentifiers
import StrapFitCore

struct FittingScreen: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Group {
            if !model.loaded {
                ProgressView(tr("common.loading"))
            } else if let g = model.currentGuitar {
                FittingView(guitar: g)
            } else {
                HomeView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.bg)
        .foregroundStyle(Theme.text)
    }
}

/// Shown while there is no guitar yet (web: screen 'home').
struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var importing = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Spacer(minLength: 40)
                Text("StrapFit").font(.largeTitle.bold())
                Text(key: "home.tagline").multilineTextAlignment(.center).foregroundStyle(Theme.muted)
                Button { model.openGuitarFlow() } label: { Text(key: "home.startWithMine") }.buttonStyle(PrimaryButtonStyle())
                Button { model.startSample() } label: { Text(key: "home.trySample").frame(maxWidth: .infinity) }.buttonStyle(SecondaryButtonStyle())
                Button { importing = true } label: { Text(key: "home.restore").frame(maxWidth: .infinity) }.buttonStyle(SecondaryButtonStyle())
                if model.failed > 0 { ErrorText(text: tr("library.loadPartial", model.failed)) }
                Label(tr("privacy.upload"), systemImage: "lock").font(.footnote).foregroundStyle(Theme.muted)
            }
            .padding(24)
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json, .data]) { result in
            if case .success(let url) = result { Task { await model.importBackup(url) } }
        }
    }
}

struct FittingView: View {
    @EnvironmentObject private var model: AppModel
    var guitar: LoadedGuitar

    @State private var showMore = false
    @State private var shotCells: [ShotCell]?
    @State private var swipeOffset: CGFloat = 0

    private var settings: Settings { model.cur }
    private var straps: [LoadedStrap] { model.activeStraps }
    private var strap: LoadedStrap? { model.currentStrap }
    private var grid: Bool { settings.compareMode == .grid && straps.count >= 2 }
    /// Phones show two cells (web: gridMax).
    private let gridMax = 2

    private var baseOptions: SceneOptions { model.sceneOptions(guitar: guitar, strap: strap) }

    private var range: StrapLengthRange? {
        var o = model.sceneOptions(guitar: guitar, strap: nil)
        o.strapLengthCm = nil
        return strapLengthRange(o)
    }

    /// Straps shown side by side: the chosen ones, or the current strap followed by the rest.
    private var gridStraps: [LoadedStrap] {
        var ids = settings.compareIds.filter { id in straps.contains { $0.id == id } }
        if ids.isEmpty {
            ids = (strap.map { [$0.id] } ?? []) + straps.map(\.id).filter { $0 != strap?.id }
        }
        if ids.count > gridMax { ids = settings.compareIds.isEmpty ? Array(ids.prefix(gridMax)) : Array(ids.suffix(gridMax)) }
        return ids.compactMap { id in straps.first { $0.id == id } }
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            if model.sampleMode { sampleBanner }
            scene
            controls
        }
        .sheet(isPresented: Binding(get: { shotCells != nil }, set: { if !$0 { shotCells = nil } })) {
            if let cells = shotCells {
                ShotSheet(cells: cells, options: Binding(
                    get: { ShotOptions(showInfo: settings.shotInfo, showAppName: settings.shotAppName) },
                    set: { model.cur.shotInfo = $0.showInfo; model.cur.shotAppName = $0.showAppName }
                )) { shotCells = nil }
                .presentationDetents([.large])
            }
        }
    }

    // MARK: Pieces

    private var header: some View {
        HStack {
            Menu {
                ForEach(model.activeGuitars) { g in
                    Button(g.guitar.name) { model.cur.guitarId = g.id }
                }
            } label: {
                Label(guitar.guitar.name, systemImage: "guitars").lineLimit(1)
            }
            .disabled(model.activeGuitars.count < 2)
            Spacer()
            if let url = safeURL, !grid {
                Link(destination: url) { Label(tr("fitting.buy"), systemImage: "cart") }.font(.footnote)
            }
            Button { shoot() } label: { Image(systemName: "camera").frame(width: 36, height: 36) }
                .accessibilityLabel(tr("shot.camera"))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 4)
    }

    private var safeURL: URL? {
        guard let s = strap?.strap.url, !s.isEmpty else { return nil }
        let safe = safeUrl(s)
        return safe.isEmpty ? nil : URL(string: safe)
    }

    private var sampleBanner: some View {
        HStack {
            Text(key: "sample.banner").font(.caption)
            Spacer()
            Button { model.openGuitarFlow() } label: { Text(key: "sample.tryMine").font(.caption.bold()) }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(Theme.accent.opacity(0.25))
    }

    @ViewBuilder private var scene: some View {
        if grid {
            HStack(spacing: 6) {
                ForEach(gridStraps) { s in
                    VStack(spacing: 4) {
                        SceneView(options: model.sceneOptions(guitar: guitar, strap: s, framing: .upper), cutout: model.cutoutImage(guitar))
                            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                        Text(s.strap.name).font(.caption).lineLimit(1)
                        if !s.strap.price.isEmpty { Text(s.strap.price).font(.caption2).foregroundStyle(Theme.muted) }
                    }
                }
            }
            .padding(.horizontal, 10)
            Text(tr("fitting.gridHint", gridMax)).font(.caption2).foregroundStyle(Theme.muted).padding(.vertical, 2)
        } else {
            ZStack(alignment: .bottom) {
                SceneView(options: baseOptions, cutout: model.cutoutImage(guitar))
                    .offset(x: swipeOffset)
                    .gesture(swipe)
                VStack(spacing: 2) {
                    Text(strap?.strap.name ?? tr("fitting.noStrap")).font(.subheadline.weight(.semibold))
                    if let p = strap?.strap.price, !p.isEmpty { Text(p).font(.caption).foregroundStyle(Theme.muted) }
                    if straps.count > 1, settings.compareMode == .swipe { Text(key: "fitting.swipeHint").font(.caption2).foregroundStyle(Theme.muted) }
                }
                .padding(.bottom, 6)
            }
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 10)
        }
    }

    /// Horizontal swipe moves to the next/previous strap.
    private var swipe: some Gesture {
        DragGesture(minimumDistance: 24)
            .onChanged { v in
                if straps.count > 1, abs(v.translation.width) > abs(v.translation.height) { swipeOffset = v.translation.width / 4 }
            }
            .onEnded { v in
                swipeOffset = 0
                guard straps.count > 1, abs(v.translation.width) > 60, abs(v.translation.width) > abs(v.translation.height) else { return }
                let i = straps.firstIndex { $0.id == strap?.id } ?? -1
                let next = v.translation.width < 0 ? (i + 1) % straps.count : (i <= 0 ? straps.count - 1 : i - 1)
                model.cur.strapId = straps[next].id
            }
    }

    private var controls: some View {
        ScrollView {
            VStack(spacing: 12) {
                strapChips
                if !grid, let r = range, r.max > r.min { lengthSlider(r) }
                DisclosureGroup(isExpanded: $showMore) { moreControls.padding(.top, 8) } label: { Text(key: "fitting.more") }
                    .tint(Theme.muted)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .frame(maxHeight: showMore ? 340 : 170)
    }

    private var strapChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                if !grid { chip(tr("fitting.noStrap"), on: strap == nil) { model.cur.strapId = nil } }
                ForEach(straps) { s in
                    if grid {
                        chip(s.strap.name, on: gridStraps.contains { $0.id == s.id }) { toggleCompare(s.id) }
                    } else {
                        chip(s.strap.name, on: s.id == strap?.id) { model.cur.strapId = s.id }
                    }
                }
                Button { model.openStrapFlow() } label: { Text(key: "fitting.addStrap") }.buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    private func chip(_ title: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).lineLimit(1).font(.subheadline)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(on ? Theme.accent : Theme.surface, in: Capsule())
                .foregroundStyle(on ? Theme.bg : Theme.text)
        }
        .buttonStyle(.plain)
    }

    private func toggleCompare(_ id: String) {
        let cur = gridStraps.map(\.id)
        if cur.contains(id) {
            if cur.count > 1 { model.cur.compareIds = cur.filter { $0 != id } }
        } else {
            model.cur.compareIds = Array((cur + [id]).suffix(gridMax))
        }
    }

    private func lengthSlider(_ r: StrapLengthRange) -> some View {
        let value = max(r.min, min(r.max, settings.strapLengthCm ?? r.def))
        return VStack(spacing: 2) {
            HStack {
                Text(key: "fitting.length").font(.subheadline)
                Spacer()
                Text(tr("common.approxCm", Int(value))).font(.subheadline.monospacedDigit()).foregroundStyle(Theme.muted)
            }
            Slider(value: Binding(get: { value }, set: { model.cur.strapLengthCm = $0.rounded() }), in: r.min...r.max, step: 1)
            HStack {
                Text(key: "fitting.lengthLow").font(.caption2)
                Spacer()
                Text(key: "fitting.lengthHigh").font(.caption2)
            }
            .foregroundStyle(Theme.muted)
        }
    }

    @ViewBuilder private var moreControls: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("", selection: Binding(get: { settings.gender }, set: { g in
                model.cur.gender = g
                model.cur.heightCm = DEFAULT_HEIGHT_CM[g] ?? 170
            })) {
                Text(key: "fitting.male").tag(Gender.male)
                Text(key: "fitting.female").tag(Gender.female)
            }
            .pickerStyle(.segmented)

            HStack {
                Text("\(tr("fitting.height")) \(Int(settings.heightCm))\(tr("common.cm"))").font(.subheadline)
                Slider(value: Binding(get: { settings.heightCm }, set: { model.cur.heightCm = $0.rounded() }),
                       in: HEIGHT_RANGE.min...HEIGHT_RANGE.max, step: 1)
            }
            Toggle(tr("fitting.leftHandedA11y"), isOn: Binding(get: { settings.leftHanded }, set: { model.cur.leftHanded = $0 }))

            Text(key: "fitting.outfit").font(.subheadline)
            outfitPicker

            if let s = strap {
                Text(key: "fitting.autoNote").font(.caption).foregroundStyle(Theme.muted)
                tuneSlider("fitting.brightness", lo: "", hi: "", get: s.strap.brightness) { v in
                    var n = s.strap; n.brightness = v; Task { await model.updateStrap(n) }
                }
                tuneSlider("fitting.warmth", lo: tr("fitting.cool"), hi: tr("fitting.warm"), get: s.strap.warmth) { v in
                    var n = s.strap; n.warmth = v; Task { await model.updateStrap(n) }
                }
            }

            if straps.count >= 2 {
                Picker("", selection: Binding(get: { settings.compareMode }, set: { model.cur.compareMode = $0 })) {
                    Text(key: "fitting.viewSwipe").tag(CompareMode.swipe)
                    Text(key: "fitting.viewGrid").tag(CompareMode.grid)
                }
                .pickerStyle(.segmented)
            } else {
                Text(key: "fitting.gridNeedMore").font(.caption).foregroundStyle(Theme.muted)
            }

            if !model.sampleMode {
                Button { model.openGuitarFlow(edit: guitar.id, pinsOnly: true) } label: { Text(key: "fitting.editPins").frame(maxWidth: .infinity) }
                    .buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    private func tuneSlider(_ key: String, lo: String, hi: String, get: Double, set: @escaping (Double) -> Void) -> some View {
        VStack(spacing: 0) {
            HStack {
                Text(key: key).font(.subheadline)
                Spacer()
                Text(lo.isEmpty ? "" : "\(lo) / \(hi)").font(.caption2).foregroundStyle(Theme.muted)
            }
            Slider(value: Binding(get: { get }, set: { set($0.rounded()) }), in: -30...30, step: 1)
        }
    }

    private var outfitPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(SOLID_PRESETS, id: \.id) { p in
                    let on = settings.outfit == .solid(color: p.color)
                    Circle().fill(color(hex: p.color)).frame(width: 34, height: 34)
                        .overlay(Circle().stroke(on ? Theme.accent : SwiftUI.Color.white.opacity(0.25), lineWidth: on ? 3 : 1))
                        .onTapGesture { model.cur.outfit = .solid(color: p.color) }
                        .accessibilityLabel(tr("fitting.colors.\(p.id)"))
                }
                ForEach(PATTERNS, id: \.self) { p in
                    chip(tr("fitting.patterns.\(p.rawValue)"), on: settings.outfit == .pattern(p)) { model.cur.outfit = .pattern(p) }
                }
                ColorPicker(tr("fitting.customColor"), selection: Binding(
                    get: { if case .solid(let c) = settings.outfit { return color(hex: c) } else { return .gray } },
                    set: { model.cur.outfit = .solid(color: hexString($0)) }), supportsOpacity: false)
                    .labelsHidden()
            }
        }
    }

    // MARK: Helpers

    private func color(hex: String) -> SwiftUI.Color {
        let v = hex.dropFirst()
        guard v.count == 6, let n = UInt32(v, radix: 16) else { return .gray }
        return SwiftUI.Color(red: Double((n >> 16) & 255) / 255, green: Double((n >> 8) & 255) / 255, blue: Double(n & 255) / 255)
    }

    private func hexString(_ c: SwiftUI.Color) -> String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(c).getRed(&r, green: &g, blue: &b, alpha: &a)
        return String(format: "#%02x%02x%02x", Int((r * 255).rounded()), Int((g * 255).rounded()), Int((b * 255).rounded()))
    }

    /// Renders the shown scene(s) into images for the share sheet.
    private func shoot() {
        let size = CGSize(width: 1080, height: 1440)
        let cutout = model.cutoutImage(guitar)
        func cell(_ s: LoadedStrap?, framing: Framing) -> ShotCell {
            let frame = makeSceneFrame(model.sceneOptions(guitar: guitar, strap: s, framing: framing), size: size, cutout: cutout)
            let info = [s?.strap.name, s?.strap.price].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            return ShotCell(image: frame.render(size: size, background: Snapshot.background), info: info.isEmpty ? nil : info)
        }
        shotCells = grid ? gridStraps.map { cell($0, framing: .upper) } : [cell(strap, framing: .full)]
    }
}

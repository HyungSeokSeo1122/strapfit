// App-wide state: library contents, settings, sample mode, navigation. Port of the state in src/app.tsx.
import SwiftUI
import StrapFitCore

enum AppTab: Hashable { case fitting, library, about }

/// Full screen flows (web screens 'setup' and 'strap').
enum Flow: Identifiable, Equatable {
    case guitar(editId: String?, pinsOnly: Bool)
    case strap(editId: String?)

    var id: String {
        switch self {
        case .guitar(let e, let p): return "guitar-\(e ?? "new")-\(p)"
        case .strap(let e): return "strap-\(e ?? "new")"
        }
    }
}

/// Straps are added to the backup nudge after this many (web: BACKUP_NUDGE_AT).
let BACKUP_NUDGE_AT = 3

@MainActor
final class AppModel: ObservableObject {
    /// Pending debounced meta writes per strap id (see updateStrap).
    private var strapSaveTasks: [String: Task<Void, Never>] = [:]
    @Published var guitars: [LoadedGuitar] = []
    @Published var straps: [LoadedStrap] = []
    @Published var failed = 0
    @Published var loaded = false
    @Published var tab: AppTab = .fitting
    @Published var flow: Flow?
    @Published var banner: Banner?
    @Published var backupNudge = false
    @Published var language: AppLanguage = AppLanguage.current {
        didSet { AppLanguage.set(language) }
    }
    @Published var settings: Settings = SettingsStore.load() {
        didSet { SettingsStore.save(settings) }
    }

    // Sample mode: nothing is saved.
    @Published var sampleMode = false
    @Published var sampleGuitars: [LoadedGuitar] = []
    @Published var sampleStraps: [LoadedStrap] = []
    @Published var sampleSettings: Settings = .default

    private var sceneGuitars: [String: SceneGuitar] = [:]
    private var cutoutImages: [String: CGImage] = [:]
    private var bannerTask: Task<Void, Never>?

    // MARK: Derived

    var activeGuitars: [LoadedGuitar] { sampleMode ? sampleGuitars : guitars }
    var activeStraps: [LoadedStrap] { sampleMode ? sampleStraps : straps }

    /// Settings of the current mode (sample settings never reach disk).
    var cur: Settings {
        get { sampleMode ? sampleSettings : settings }
        set { if sampleMode { sampleSettings = newValue } else { settings = newValue } }
    }

    var currentGuitar: LoadedGuitar? {
        let list = activeGuitars
        return list.first { $0.id == cur.guitarId } ?? list.first
    }

    var currentStrap: LoadedStrap? { activeStraps.first { $0.id == cur.strapId } }

    // MARK: Loading

    func load() async {
        let lib = await Library.shared.loadAll()
        guitars = lib.guitars
        straps = lib.straps
        failed = lib.failed
        sceneGuitars = [:]
        cutoutImages = [:]
        loaded = true
    }

    // MARK: Scene helpers

    func sceneGuitar(_ g: LoadedGuitar) -> SceneGuitar {
        if let s = sceneGuitars[g.id] { return s }
        let s = SceneGuitar(guitar: g.guitar, cutout: g.cutout)
        sceneGuitars[g.id] = s
        return s
    }

    func cutoutImage(_ g: LoadedGuitar) -> CGImage? {
        if let c = cutoutImages[g.id] { return c }
        let c = ImageBridge.cgImage(from: g.cutout)
        if let c { cutoutImages[g.id] = c }
        return c
    }

    func sceneOptions(guitar g: LoadedGuitar, strap: LoadedStrap?, framing: Framing = .full) -> SceneOptions {
        let s = cur
        return SceneOptions(guitar: sceneGuitar(g), strap: strap?.strap, strapTexture: strap?.texture, strapLengthCm: s.strapLengthCm,
                            gender: s.gender, heightCm: s.heightCm, leftHanded: s.leftHanded, outfit: s.outfit, framing: framing)
    }

    // MARK: Notices

    func show(_ text: String, error: Bool = false) {
        let b = Banner(text: text, isError: error)
        banner = b
        bannerTask?.cancel()
        bannerTask = Task {
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            if !Task.isCancelled, banner?.id == b.id { banner = nil }
        }
    }

    // MARK: Navigation

    func startSample() {
        sampleGuitars = Samples.guitars()
        sampleStraps = Samples.straps()
        guard !sampleGuitars.isEmpty else {
            show(tr("sample.loadError"), error: true)
            return
        }
        var s = settings
        s.guitarId = sampleGuitars.first?.id
        s.strapId = sampleStraps.first?.id
        s.strapLengthCm = nil
        sampleSettings = s
        sampleMode = true
        tab = .fitting
    }

    func endSample() {
        sampleMode = false
        sampleGuitars = []
        sampleStraps = []
    }

    func openGuitarFlow(edit id: String? = nil, pinsOnly: Bool = false) {
        endSample()
        flow = .guitar(editId: id, pinsOnly: pinsOnly)
    }

    func openStrapFlow(edit id: String? = nil) {
        if sampleMode { endSample() }
        flow = .strap(editId: id)
    }

    // MARK: Saving (web: onGuitarDone / onStrapDone)

    func guitarSaved(_ g: LoadedGuitar) {
        sceneGuitars[g.id] = nil
        cutoutImages[g.id] = nil
        if let i = guitars.firstIndex(where: { $0.id == g.id }) { guitars[i] = g } else { guitars.append(g) }
        Flag.set(.guitarTipsDone)
        settings.guitarId = g.id
        flow = nil
        tab = .fitting
    }

    /// Returns true when the saved strap was the one that crosses the backup nudge threshold.
    func strapSaved(_ s: LoadedStrap, select: Bool) {
        if let i = straps.firstIndex(where: { $0.id == s.id }) { straps[i] = s } else { straps.append(s) }
        Flag.set(.strapTipsDone)
        if select { settings.strapId = s.id }
        if straps.count >= BACKUP_NUDGE_AT, !Flag.isSet(.backupNudgeShown) {
            Flag.set(.backupNudgeShown)
            backupNudge = true
        }
    }

    func deleteGuitar(_ id: String) async -> Bool {
        do {
            try await Library.shared.deleteGuitar(id: id)
            guitars.removeAll { $0.id == id }
            sceneGuitars[id] = nil
            cutoutImages[id] = nil
            if settings.guitarId == id { settings.guitarId = nil }
            return true
        } catch {
            return false
        }
    }

    func deleteStrap(_ id: String) async -> Bool {
        do {
            strapSaveTasks[id]?.cancel()
            try await Library.shared.deleteStrap(id: id)
            straps.removeAll { $0.id == id }
            if settings.strapId == id { settings.strapId = nil }
            settings.compareIds.removeAll { $0 == id }
            return true
        } catch {
            return false
        }
    }

    func deleteAll() async -> Bool {
        var ok = true
        for id in await Library.shared.guitarIds() { if (try? await Library.shared.deleteGuitar(id: id)) == nil { ok = false } }
        strapSaveTasks.values.forEach { $0.cancel() }
        for id in await Library.shared.strapIds() { if (try? await Library.shared.deleteStrap(id: id)) == nil { ok = false } }
        SettingsStore.clear()
        settings = .default
        await load()
        return ok
    }

    /// Applies a strap whose brightness/warmth changed (web: onStrapChange). The memory update is immediate and ordered
    /// (callers run on the main actor); the disk write is debounced and only touches meta.json, so the latest value wins.
    func updateStrap(_ s: Strap) async {
        if sampleMode {
            if let i = sampleStraps.firstIndex(where: { $0.id == s.id }) { sampleStraps[i].strap = s }
            return
        }
        guard let i = straps.firstIndex(where: { $0.id == s.id }) else { return }
        straps[i].strap = s
        strapSaveTasks[s.id]?.cancel()
        strapSaveTasks[s.id] = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 400_000_000)
            if Task.isCancelled { return }
            do { try await Library.shared.saveStrapMeta(s) } catch { self?.show(tr("library.saveError"), error: true) }
        }
    }
}

// MARK: Backup (shared by Library and the empty fitting screen)

extension AppModel {
    func importBackup(_ url: URL) async {
        do {
            let r = try await Backup.importFile(at: url)
            if let s = r.settings { settings = s }
            await load()
            var parts = [r.guitars + r.straps > 0 ? tr("library.imported", r.guitars, r.straps) : tr("library.importedNothing")]
            if r.existing > 0, r.guitars + r.straps > 0 { parts.append(tr("library.importedExisting", r.existing)) }
            if r.broken > 0 { parts.append(tr("library.importedBroken", r.broken)) }
            show(parts.joined(separator: " "))
        } catch is Backup.FormatError {
            show(tr("library.importError"), error: true)
        } catch {
            show(tr("library.saveError"), error: true)
        }
    }
}

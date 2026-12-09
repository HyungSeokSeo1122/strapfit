// Library: guitars, straps, backup. Port of src/screens/Library.tsx.
import SwiftUI
import UniformTypeIdentifiers
import StrapFitCore

struct LibraryScreen: View {
    @EnvironmentObject private var model: AppModel

    private enum Busy { case export, importing }
    private struct DeleteTarget: Identifiable {
        enum Kind { case guitar, strap }
        let kind: Kind
        let id: String
        let name: String
    }

    @State private var busy: Busy?
    @State private var importing = false
    @State private var shareURL: URL?
    @State private var toDelete: DeleteTarget?

    var body: some View {
        NavigationStack {
            List {
                if model.failed > 0 { Text(tr("library.loadPartial", model.failed)).font(.footnote).foregroundStyle(Theme.danger) }
                guitarsSection
                strapsSection
                backupSection
                Section {
                    Text(key: "library.privacy").font(.footnote).foregroundStyle(Theme.muted)
                    Button { model.tab = .about } label: { Text(key: "privacy.link") }
                }
                .listRowBackground(Theme.bg)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle(tr("library.title"))
            .foregroundStyle(Theme.text)
        }
        .sheet(item: Binding(get: { shareURL.map(ShareItem.init) }, set: { if $0 == nil { shareURL = nil } })) { item in
            ShareSheet(items: [item.url]).presentationDetents([.medium, .large])
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json, .data]) { result in
            guard case .success(let url) = result else { return }
            busy = .importing
            Task {
                await model.importBackup(url)
                busy = nil
            }
        }
        .alert(item: $toDelete) { t in
            Alert(title: Text(t.kind == .guitar ? tr("library.confirmDeleteGuitar", t.name) : tr("library.confirmDeleteStrap", t.name)),
                  primaryButton: .destructive(Text(tr("common.delete"))) { Task { await delete(t) } },
                  secondaryButton: .cancel(Text(tr("common.cancel"))))
        }
    }

    private struct ShareItem: Identifiable {
        let url: URL
        var id: URL { url }
    }

    // MARK: Sections

    private var guitarsSection: some View {
        Section(tr("library.guitars")) {
            ForEach(model.guitars) { g in
                row(title: g.guitar.name,
                    subtitle: "\(tr("setup.kind.\(g.guitar.kind.rawValue)")) · \(Int(g.guitar.lengthCm))\(tr("common.cm"))" + (g.id == model.settings.guitarId ? " · \(tr("library.current"))" : ""),
                    wear: { model.settings.guitarId = g.id; model.endSample(); model.tab = .fitting },
                    edit: { model.openGuitarFlow(edit: g.id) },
                    delete: { toDelete = DeleteTarget(kind: .guitar, id: g.id, name: g.guitar.name) })
            }
            Button { model.openGuitarFlow() } label: { Text(key: "library.addGuitar") }
        }
        .listRowBackground(Theme.surface)
    }

    private var strapsSection: some View {
        Section(tr("library.straps")) {
            if model.straps.isEmpty { Text(key: "library.noStraps").font(.footnote).foregroundStyle(Theme.muted) }
            ForEach(model.straps) { s in
                row(title: s.strap.name,
                    subtitle: [s.strap.price, "\(s.strap.widthCm.formatted())\(tr("common.cm"))",
                               tr(s.strap.mode == .tile ? "strap.style.repeat" : "strap.style.stretch")].filter { !$0.isEmpty }.joined(separator: " · "),
                    wear: { model.settings.strapId = s.id; model.endSample(); model.tab = .fitting },
                    edit: { model.openStrapFlow(edit: s.id) },
                    delete: { toDelete = DeleteTarget(kind: .strap, id: s.id, name: s.strap.name) })
            }
            Button { model.openStrapFlow() } label: { Text(key: "library.addStrap") }
        }
        .listRowBackground(Theme.surface)
    }

    private var backupSection: some View {
        Section(tr("library.backup")) {
            Text(key: "library.backupHint").font(.footnote).foregroundStyle(Theme.muted)
            Button { Task { await export() } } label: {
                Text(busy == .export ? tr("library.exporting") : tr("library.exportBtn"))
            }
            .disabled(busy != nil || (model.guitars.isEmpty && model.straps.isEmpty))
            Button { importing = true } label: {
                Text(busy == .importing ? tr("library.importing") : tr("library.importBtn"))
            }
            .disabled(busy != nil)
        }
        .listRowBackground(Theme.surface)
    }

    private func row(title: String, subtitle: String, wear: @escaping () -> Void, edit: @escaping () -> Void,
                     delete: @escaping () -> Void) -> some View {
        HStack {
            Button(action: wear) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.body.weight(.medium)).lineLimit(1)
                    Text(subtitle).font(.caption).foregroundStyle(Theme.muted).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
            Button(action: edit) { Text(key: "common.edit") }.buttonStyle(SecondaryButtonStyle())
            Button(action: delete) { Text(key: "common.delete") }.buttonStyle(SecondaryButtonStyle(danger: true))
        }
    }

    // MARK: Actions

    private func export() async {
        busy = .export
        defer { busy = nil }
        do {
            shareURL = try await Backup.make(settings: model.settings)
            model.show(tr("library.exported"))
        } catch {
            model.show(tr("library.exportError"), error: true)
        }
    }

    private func delete(_ t: DeleteTarget) async {
        let ok = t.kind == .guitar ? await model.deleteGuitar(t.id) : await model.deleteStrap(t.id)
        if !ok { model.show(tr("library.deleteError"), error: true) }
    }
}

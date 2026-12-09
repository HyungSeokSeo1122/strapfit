// About: language, privacy, license, credits. Port of src/screens/About.tsx.
import SwiftUI

struct AboutScreen: View {
    @EnvironmentObject private var model: AppModel
    @State private var confirmDelete = false
    @State private var state: DeleteState = .idle

    private enum DeleteState { case idle, busy, done, error }

    private static let sourceURL = URL(string: "https://github.com/wildcattttt/strapfit")!

    var body: some View {
        NavigationStack {
            List {
                Section(tr("about.langTitle")) {
                    Picker("", selection: $model.language) {
                        ForEach(AppLanguage.allCases) { l in Text(l.label).tag(l) }
                    }
                    .pickerStyle(.segmented)
                }
                .listRowBackground(Theme.surface)

                Section(tr("about.storedTitle")) {
                    Text(tx("about.privacyIos")).font(.footnote)
                    Text(tx("about.storedIos")).font(.footnote)
                }
                .listRowBackground(Theme.surface)

                Section(tr("about.deleteTitle")) {
                    Text(tx("about.deleteIos")).font(.footnote)
                    Button(role: .destructive) { confirmDelete = true } label: {
                        Text(state == .busy ? tr("common.loading") : tr("about.deleteAll"))
                    }
                    .disabled(state == .busy)
                    if state == .done { Text(key: "about.deleted").font(.footnote) }
                    if state == .error { Text(key: "library.deleteError").font(.footnote).foregroundStyle(Theme.danger) }
                }
                .listRowBackground(Theme.surface)

                Section {
                    Text(tx("about.license")).font(.footnote)
                    Link(destination: Self.sourceURL) { Text(key: "about.source") }
                }
                .listRowBackground(Theme.surface)

                Section(tx("about.credits")) {
                    Text("Mannequin images: AI-generated with ChatGPT (see ios/StrapFit/Resources/Images/CREDITS.md).").font(.caption)
                    Text("Sample guitar: Wikimedia Commons, \"Solid body electric guitar.png\" by Mokarapedia, CC0 1.0.").font(.caption)
                    Text("Sample straps: drawn in code.").font(.caption)
                    Text("Background removal: Apple Vision framework (on device).").font(.caption)
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle(tr("about.title"))
            .foregroundStyle(Theme.text)
        }
        .alert(tr("about.confirmDeleteAll"), isPresented: $confirmDelete) {
            Button(tr("common.delete"), role: .destructive) {
                state = .busy
                Task { state = await model.deleteAll() ? .done : .error }
            }
            Button(tr("common.cancel"), role: .cancel) {}
        }
    }
}

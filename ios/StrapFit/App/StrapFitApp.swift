// App entry and root navigation (port of src/app.tsx).
import SwiftUI
import StrapFitCore

@main
struct StrapFitApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environment(\.locale, model.language.locale)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
                .task { await model.load() }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack(alignment: .bottom) {
            Theme.bg.ignoresSafeArea()
            TabView(selection: $model.tab) {
                FittingScreen()
                    .tabItem { Label(tx("tab.fitting"), systemImage: "figure.stand") }
                    .tag(AppTab.fitting)
                LibraryScreen()
                    .tabItem { Label(tr("library.title"), systemImage: "guitars") }
                    .tag(AppTab.library)
                AboutScreen()
                    .tabItem { Label(tx("tab.about"), systemImage: "info.circle") }
                    .tag(AppTab.about)
            }
            if let b = model.banner {
                BannerView(banner: b)
                    .padding(.bottom, 64)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .onTapGesture { model.banner = nil }
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.banner)
        .fullScreenCover(item: $model.flow) { flow in
            switch flow {
            case .guitar(let id, let pinsOnly):
                SetupFlow(editId: id, pinsOnly: pinsOnly)
            case .strap(let id):
                StrapFlow(editId: id)
            }
        }
        .alert(tr("backupNudge.title"), isPresented: $model.backupNudge) {
            Button(tr("backupNudge.go")) { model.tab = .library }
            Button(tr("common.close"), role: .cancel) {}
        } message: {
            Text(tr("backupNudge.body"))
        }
    }
}

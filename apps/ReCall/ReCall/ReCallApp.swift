import SwiftUI

@main
struct ReCallApp: App {
    @State private var auth = AuthSession.shared

    init() {
        AppFonts.registerIfNeeded()
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if auth.isBootstrapping {
                    // O fundo vem do .background da raiz (fora do layout).
                    ProgressView()
                        .controlSize(.large)
                        .tint(Theme.accent)
                } else if let user = auth.user {
                    // .id: troca de conta recria a Home (estado e tour do novo usuário).
                    HomeView(userId: user.id)
                        .id(user.id)
                } else {
                    AuthView(session: auth)
                }
            }
            .frame(minWidth: 960, minHeight: 680)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                Color.clear
                    .overlay { ReferenceBackgroundView() }
                    .clipped()
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }
            .background(Theme.bg)
            .preferredColorScheme(.dark)
            .task {
                await auth.bootstrap()
                await AppTelemetry.trackLaunch(apiBase: AppSettings.shared.apiBaseURLValue)
            }
            .animation(.easeOut(duration: 0.25), value: auth.isLoggedIn)
            .animation(.easeOut(duration: 0.2), value: auth.isBootstrapping)
        }
        .windowStyle(.hiddenTitleBar)
        .windowResizability(.contentMinSize)
        .defaultSize(width: 1120, height: 860)
        .commands {
            CommandGroup(replacing: .newItem) {}
        }
    }
}

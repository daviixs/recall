import SwiftUI

@main
struct ReCallApp: App {
    init() {
        AppFonts.registerIfNeeded()
    }

    var body: some Scene {
        WindowGroup {
            HomeView()
                .frame(minWidth: 960, minHeight: 680)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                // Fundo como background: a foto (scaledToFill) não dita o tamanho do layout.
                .background {
                    // Recorta a foto no próprio fundo (incluindo a barra de título).
                    Color.clear
                        .overlay { ReferenceBackgroundView() }
                        .clipped()
                        .ignoresSafeArea()
                        .allowsHitTesting(false)
                }
            .background(Theme.bg)
            .preferredColorScheme(.dark)
            .task {
                await AppTelemetry.trackLaunch(apiBase: AppSettings.shared.apiBaseURLValue)
            }
        }
        .windowStyle(.hiddenTitleBar)
        .windowResizability(.contentMinSize)
        .defaultSize(width: 1120, height: 860)
        .commands {
            CommandGroup(replacing: .newItem) {}
        }
    }
}

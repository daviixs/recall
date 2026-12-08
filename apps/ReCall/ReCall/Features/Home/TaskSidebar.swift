import SwiftUI

enum SidebarItem: String, CaseIterable, Identifiable {
    case home
    case study
    case streak
    case vault
    case pomodoro
    case session
    case settings

    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .home: "house.fill"
        case .study: "plus.rectangle.on.folder.fill"
        case .streak: "flame.fill"
        case .vault: "folder.fill"
        case .settings: "gearshape.fill"
        case .pomodoro: "timer"
        case .session: "play.circle.fill"
        }
    }

    var label: String {
        switch self {
        case .home: "Home"
        case .study: "O que estudar"
        case .streak: "Streak / Metas"
        case .vault: "ESTUDOS"
        case .settings: "Ajustes"
        case .pomodoro: "Pomodoro"
        case .session: "Cards / Sessão"
        }
    }

    var shortLabel: String {
        switch self {
        case .home: "home"
        case .study: "estudar"
        case .streak: "metas"
        case .vault: "vault"
        case .settings: "ajustes"
        case .pomodoro: "foco"
        case .session: "cards"
        }
    }

    var description: String {
        switch self {
        case .home:
            "Painel do dia: progresso, calendário, plano e kanban."
        case .study:
            "Crie e edite o que vai para o kanban (A estudar / Estudando / Feito)."
        case .streak:
            "Crie metas, marque o dia e acompanhe a sequência."
        case .vault:
            "Conecte a pasta ESTUDOS e leia as notas .md do dia."
        case .settings:
            "Caminho do vault, provedor LLM e preferências do app."
        case .pomodoro:
            "Timer de foco com tarefas puxadas do kanban."
        case .session:
            "Biblioteca de cards e sessão LLM (3 abertas + 2 fechadas)."
        }
    }
}

/// Top navigation: brand + glass pill tabs (referência Liquid Glass).
struct TopNavBar: View {
    @Binding var selection: SidebarItem
    @Namespace private var pillNamespace

    private let items: [SidebarItem] = SidebarItem.allCases

    var body: some View {
        HStack(spacing: 14) {
            brand

            Spacer(minLength: 8)

            HStack(spacing: 2) {
                ForEach(items) { item in
                    tabButton(item)
                }
            }
            .padding(4)
            .liquidGlassCapsule()
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.top, 14)
        .padding(.bottom, 8)
    }

    private var brand: some View {
        HStack(spacing: 10) {
            Image("BrandLogo")
                .resizable()
                .scaledToFill()
                .frame(width: 30, height: 30)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .shadow(color: Theme.cat1.opacity(0.45), radius: 10, y: 4)

            Text("ReCall")
                .font(Theme.brandFont)
                .foregroundStyle(Theme.text)
                .tracking(-0.2)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("ReCall")
    }

    private func tabButton(_ item: SidebarItem) -> some View {
        Button {
            withAnimation(.spring(response: 0.32, dampingFraction: 0.86)) {
                selection = item
            }
        } label: {
            HStack(spacing: 7) {
                Image(systemName: item.symbol)
                    .font(.system(size: 12, weight: .semibold))
                Text(item.shortLabel)
                    .font(Theme.navFont)
            }
            .foregroundStyle(selection == item ? Theme.text : Theme.muted)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background {
                if selection == item {
                    Capsule()
                        .fill(
                            LinearGradient(
                                colors: [
                                    Color.white.opacity(0.26),
                                    Color.white.opacity(0.08)
                                ],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                        )
                        .overlay {
                            Capsule()
                                .strokeBorder(Theme.edgeHighlight.opacity(0.7), lineWidth: 1)
                        }
                        .matchedGeometryEffect(id: "nav-pill", in: pillNamespace)
                }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help("\(item.label)\n\(item.description)")
        .accessibilityLabel(item.label)
        .accessibilityHint(item.description)
        .accessibilityAddTraits(selection == item ? .isSelected : [])
    }
}

typealias TaskSidebar = TopNavBar

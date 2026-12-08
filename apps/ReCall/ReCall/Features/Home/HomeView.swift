import SwiftUI

struct HomeView: View {
    @State private var viewModel = HomeViewModel()
    @State private var pomodoro = PomodoroViewModel()
    @State private var streak = StreakViewModel()
    @State private var cards = CardsViewModel()
    @State private var settings = AppSettings.shared
    @State private var sidebarSelection: SidebarItem = .home
    @State private var sessionStubMessage: String?

    var body: some View {
        VStack(spacing: 0) {
            TopNavBar(selection: $sidebarSelection)

            Group {
                switch sidebarSelection {
                case .home:
                    dashboard
                        .task(id: sidebarSelection) {
                            await viewModel.refreshPlan(cards: cards.cards)
                        }
                case .study:
                    StudyPlannerView(home: viewModel)
                case .streak:
                    StreakView(viewModel: streak)
                case .pomodoro:
                    PomodoroView(home: viewModel, pomodoro: pomodoro)
                case .session:
                    CardsView(viewModel: cards)
                case .vault:
                    VaultView(settings: settings)
                case .settings:
                    SettingsView(settings: settings)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color.clear)
        .preferredColorScheme(.dark)
        .task {
            // Keychain → API RAM antes das features que usam LLM.
            _ = try? await EstudosAPIClient().syncLLMKeyFromKeychain(provider: settings.llmProvider)

            async let homeLoad: Void = viewModel.loadFromAPI()
            async let streakLoad: Void = streak.loadFromAPI()
            async let pomodoroLoad: Void = pomodoro.loadFromAPI()
            async let cardsLoad: Void = cards.loadFromAPI()
            _ = await (homeLoad, streakLoad, pomodoroLoad, cardsLoad)
            if !viewModel.usesRemoteAPI {
                viewModel.rebuildTodayPlan(cards: cards.cards)
            }
        }
        .onChange(of: viewModel.studyItems) { _, _ in
            Task { await viewModel.refreshPlan(cards: cards.cards) }
        }
        .alert("Em breve", isPresented: Binding(
            get: { sessionStubMessage != nil },
            set: { if !$0 { sessionStubMessage = nil } }
        )) {
            Button("Ok", role: .cancel) { sessionStubMessage = nil }
        } message: {
            Text(sessionStubMessage ?? "")
        }
    }

    private var dashboard: some View {
        let showingDay = viewModel.selectedDay != nil
        let sidebarWidth: CGFloat = 320
        let grid = HStack(alignment: .top, spacing: Theme.gutter) {
            VStack(spacing: Theme.gutter) {
                HStack(spacing: Theme.gutter) {
                    MonthGoalView(goal: viewModel.monthGoal, monthTitle: viewModel.monthTitle)
                        .frame(maxWidth: showingDay ? 280 : .infinity)

                    if let selected = viewModel.selectedDay {
                        DayDetailView(
                            day: selected,
                            log: viewModel.log(for: selected.id),
                            completedGoals: viewModel.completedGoals(for: selected.id)
                                ?? streak.goalsCompleted(on: selected.id),
                            isLoading: viewModel.dayDetailLoading,
                            onClose: { viewModel.clearCalendarSelection() }
                        )
                        .frame(maxWidth: .infinity)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                    }
                }
                .frame(height: showingDay ? 320 : 260)
                .animation(.spring(response: 0.35, dampingFraction: 0.86), value: viewModel.selectedCalendarDay)

                TodayPlanView(
                    entries: viewModel.planEntries,
                    progressLabel: viewModel.planProgressLabel,
                    onStartSession: {
                        sidebarSelection = .session
                        cards.startSession(dueOnly: true)
                    }
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            // Coluna direita: calendário + kanban com gutter explícito
            // (evita o morph do GlassEffectContainer colar os dois painéis).
            VStack(spacing: Theme.gutter) {
                MonthCalendarView(
                    days: viewModel.calendarDays,
                    monthTitle: viewModel.monthTitle,
                    selectedDay: viewModel.selectedCalendarDay,
                    onSelectDay: { viewModel.selectCalendarDay($0) }
                )
                .frame(height: showingDay ? 320 : 260)
                .clipped()

                StudyKanbanView(viewModel: viewModel)
                    .frame(maxHeight: .infinity)
            }
            .frame(width: sidebarWidth)
        }
        .padding(Theme.gutter)

        return Group {
            if #available(macOS 26.0, *) {
                // spacing baixo = glass só morpha se os painéis estiverem quase colados
                GlassEffectContainer(spacing: 4) { grid }
            } else {
                grid
            }
        }
    }

    private func placeholderPanel(title: String, bodyText: String) -> some View {
        GlassPanel {
            VStack(alignment: .leading, spacing: 12) {
                DotMatrixText(text: title, dot: 2.6, gap: 1.1, lit: Theme.accent)
                Text(bodyText)
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.muted)
                Spacer()
            }
        }
        .padding(Theme.gutter)
    }
}

#Preview {
    HomeView()
        .frame(width: 1120, height: 860)
}

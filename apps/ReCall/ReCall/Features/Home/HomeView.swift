import SwiftUI

struct HomeView: View {
    let userId: String
    @State private var viewModel = HomeViewModel()
    @State private var pomodoro = PomodoroViewModel()
    @State private var streak = StreakViewModel()
    @State private var cards = CardsViewModel()
    @State private var settings = AppSettings.shared
    @State private var sidebarSelection: SidebarItem = .home
    @State private var sessionStubMessage: String?
    @State private var tabTour = TabTourCoordinator()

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
                    SettingsView(settings: settings, onRestartTabTour: restartTabTour)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color.clear)
        .preferredColorScheme(.dark)
        .overlay {
            if tabTour.isActive {
                TabTourOverlay(tour: tabTour, onFinished: finishTabTour)
                    .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: tabTour.isActive)
        .overlay(alignment: .bottom) {
            if let message = currentError {
                ErrorToast(message: message) { clearErrors() }
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task(id: message) {
                        try? await Task.sleep(for: .seconds(6))
                        clearErrors()
                    }
            }
        }
        .animation(.easeOut(duration: 0.2), value: currentError)
        .onAppear {
            // Tour no primeiro frame — não espera a rede.
            tabTour.startIfNeeded(hasCompleted: settings.hasCompletedTabTour(userId: userId))
            if tabTour.isActive {
                sidebarSelection = tabTour.currentItem
            }
        }
        .task {
            // Keychain → API RAM antes das features que usam LLM.
            let api = EstudosAPIClient()
            _ = try? await api.setLLMProvider(settings.llmProvider)
            _ = try? await api.syncLLMSettings(
                provider: settings.llmProvider,
                model: settings.llmModel(for: settings.llmProvider)
            )

            async let homeLoad: Void = viewModel.loadFromAPI()
            async let streakLoad: Void = streak.loadFromAPI()
            async let pomodoroLoad: Void = pomodoro.loadFromAPI()
            async let cardsLoad: Void = cards.loadFromAPI()
            _ = await (homeLoad, streakLoad, pomodoroLoad, cardsLoad)
            if !viewModel.usesRemoteAPI {
                viewModel.rebuildTodayPlan(cards: cards.cards)
            }
        }
        .onChange(of: tabTour.stepIndex) { _, _ in
            guard tabTour.isActive else { return }
            withAnimation(.easeOut(duration: 0.18)) {
                sidebarSelection = tabTour.currentItem
            }
        }
        .onChange(of: tabTour.isActive) { _, active in
            if active {
                withAnimation(.easeOut(duration: 0.18)) {
                    sidebarSelection = tabTour.currentItem
                }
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

    /// Última falha de qualquer área (kanban, metas, foco).
    private var currentError: String? {
        viewModel.lastError ?? streak.lastError ?? pomodoro.lastError
    }

    private func clearErrors() {
        viewModel.lastError = nil
        streak.lastError = nil
        pomodoro.lastError = nil
    }

    private func restartTabTour() {
        tabTour.restart()
        sidebarSelection = tabTour.currentItem
    }

    private func finishTabTour() {
        settings.markTabTourCompleted(userId: userId)
        sidebarSelection = .home
    }

    private var dashboard: some View {
        let showingDay = viewModel.selectedDay != nil

        return GeometryReader { geo in
            let sideWidth = min(max(geo.size.width * 0.30, 280), 420)
            let topMin: CGFloat = showingDay ? 240 : 200

            HStack(alignment: .top, spacing: Theme.gutter) {
                VStack(spacing: Theme.gutter) {
                    isolatedGlass {
                    HStack(spacing: Theme.gutter) {
                        MonthGoalView(goal: viewModel.monthGoal, monthTitle: viewModel.monthTitle)
                            .frame(maxWidth: showingDay ? 300 : .infinity)
                            .frame(maxHeight: .infinity)

                        if let selected = viewModel.selectedDay {
                            DayDetailView(
                                day: selected,
                                log: viewModel.log(for: selected.id),
                                completedGoals: viewModel.completedGoals(for: selected.id)
                                    ?? streak.goalsCompleted(on: selected.id),
                                isLoading: viewModel.dayDetailLoading,
                                onClose: { viewModel.clearCalendarSelection() }
                            )
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .transition(.move(edge: .trailing).combined(with: .opacity))
                        }
                    }
                    }
                    .frame(minHeight: topMin)
                    .frame(maxWidth: .infinity)
                    // Altura pelo conteúdo: não invade o Plano de hoje.
                    .fixedSize(horizontal: false, vertical: true)
                    .animation(.spring(response: 0.35, dampingFraction: 0.86), value: viewModel.selectedCalendarDay)

                    isolatedGlass {
                    TodayPlanView(
                        entries: viewModel.planEntries,
                        progressLabel: viewModel.planProgressLabel,
                        onStartSession: {
                            sidebarSelection = .session
                            cards.startSession(dueOnly: true)
                        }
                    )
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .layoutPriority(2)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                VStack(spacing: Theme.gutter) {
                    isolatedGlass {
                        MonthCalendarView(
                            days: viewModel.calendarDays,
                            monthTitle: viewModel.monthTitle,
                            selectedDay: viewModel.selectedCalendarDay,
                            onSelectDay: { viewModel.selectCalendarDay($0) }
                        )
                    }
                    // Altura ideal do calendário (células proporcionais); o kanban fica com o resto.
                    .fixedSize(horizontal: false, vertical: true)

                    isolatedGlass {
                        StudyKanbanView(viewModel: viewModel)
                    }
                    .frame(maxHeight: .infinity)
                    .layoutPriority(2)
                }
                .frame(width: sideWidth)
                .frame(maxHeight: .infinity)
            }
            .padding(Theme.gutter)
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
        }
    }

    @ViewBuilder
    private func isolatedGlass<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        if #available(macOS 26.0, *) {
            GlassEffectContainer(spacing: 0) { content() }
        } else {
            content()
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
    HomeView(userId: "preview")
        .frame(width: 1120, height: 860)
}

/// Aviso curto de erro, sem texto técnico (mensagens já vêm traduzidas da API).
private struct ErrorToast: View {
    let message: String
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Color(red: 1.0, green: 0.62, blue: 0.35))
            Text(message)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(Theme.text)
                .lineLimit(3)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Theme.muted)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Fechar aviso")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: 560)
        .liquidGlassCapsule()
    }
}

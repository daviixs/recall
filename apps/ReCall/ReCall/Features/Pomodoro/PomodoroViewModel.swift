import Foundation
import Observation

enum PomodoroPhase: String {
    case focus = "FOCO"
    case shortBreak = "PAUSA"
}

@MainActor
@Observable
final class PomodoroViewModel {
    var phase: PomodoroPhase = .focus
    var remainingSeconds: Int = 25 * 60
    var isRunning: Bool = false
    var selectedTaskID: UUID?
    var completedFocusSessions: Int = 0
    var focusMinutes: Int = 25
    var breakMinutes: Int = 5
    var usesRemoteAPI: Bool = false
    var statusMessage: String?
    /// Falha para o usuário (aviso flutuante na Home).
    var lastError: String?

    private var tickTask: Task<Void, Never>?
    private let api: EstudosAPIClient

    init(api: EstudosAPIClient = EstudosAPIClient()) {
        self.api = api
    }

    var displayTime: String {
        let minutes = remainingSeconds / 60
        let seconds = remainingSeconds % 60
        return String(format: "%02d:%02d", minutes, seconds)
    }

    private var phaseSeconds: Int {
        phase == .focus ? focusMinutes * 60 : breakMinutes * 60
    }

    func loadFromAPI() async {
        do {
            let state = try await api.fetchPomodoro()
            apply(state)
            usesRemoteAPI = true
            statusMessage = "Pomodoro · API"
            if state.isRunning {
                startLocalTick()
            }
        } catch {
            usesRemoteAPI = false
            lastError = "Sem conexão com o servidor: \(error.localizedDescription)"
        }
    }

    func selectTask(_ id: UUID?) {
        selectedTaskID = id
        guard usesRemoteAPI else { return }
        Task {
            do {
                let state = try await api.selectPomodoroTask(id)
                apply(state, preserveRunningTick: true)
            } catch {
                lastError = "Falha ao selecionar tarefa"
            }
        }
    }

    /// Troca Foco/Pausa só quando o timer está parado (tabs estilo Pomofocus).
    func selectPhase(_ next: PomodoroPhase) {
        guard !isRunning, phase != next else { return }
        phase = next
        remainingSeconds = phaseSeconds
        guard usesRemoteAPI else { return }
        Task {
            do {
                let apiPhase = next == .focus ? "focus" : "shortBreak"
                let state = try await api.setPomodoroPhase(apiPhase)
                apply(state)
            } catch {
                lastError = "Falha ao trocar fase"
            }
        }
    }

    func toggle(home: HomeViewModel) {
        if isRunning {
            pause()
        } else {
            start(home: home)
        }
    }

    func start(home: HomeViewModel) {
        guard selectedTaskID != nil || phase == .shortBreak else { return }
        if let id = selectedTaskID,
           let item = home.studyItems.first(where: { $0.id == id }),
           item.column == .todo {
            home.move(item, to: .doing)
        }

        if usesRemoteAPI {
            Task {
                do {
                    let state = try await api.startPomodoro()
                    apply(state)
                    startLocalTick(home: home)
                } catch {
                    lastError = "Falha ao iniciar: \(error.localizedDescription)"
                }
            }
            return
        }

        isRunning = true
        startLocalTick(home: home)
    }

    func pause() {
        stopLocalTick()
        isRunning = false

        guard usesRemoteAPI else { return }
        Task {
            do {
                let state = try await api.pausePomodoro()
                apply(state)
            } catch {
                lastError = "Falha ao pausar"
            }
        }
    }

    func reset() {
        stopLocalTick()
        if usesRemoteAPI {
            Task {
                do {
                    let state = try await api.resetPomodoro()
                    apply(state)
                } catch {
                    lastError = "Falha ao resetar"
                    remainingSeconds = phaseSeconds
                    isRunning = false
                }
            }
            return
        }
        isRunning = false
        remainingSeconds = phaseSeconds
    }

    func skip(home: HomeViewModel) {
        stopLocalTick()
        if usesRemoteAPI {
            Task {
                do {
                    let previousPhase = phase
                    let state = try await api.skipPomodoro()
                    if previousPhase == .focus {
                        let taskTitle = selectedTaskID.flatMap { id in
                            home.studyItems.first(where: { $0.id == id })?.title
                        }
                        home.recordFocusSession(taskTitle: taskTitle, minutes: focusMinutes)
                        if let id = selectedTaskID,
                           let item = home.studyItems.first(where: { $0.id == id }) {
                            home.move(item, to: .done)
                        }
                        await home.loadDayDetail(for: .now)
                    }
                    apply(state)
                } catch {
                    lastError = "Falha ao pular"
                    completePhaseLocal(home: home)
                }
            }
            return
        }
        completePhaseLocal(home: home)
    }

    func updateSettings(focusMinutes: Int? = nil, breakMinutes: Int? = nil) {
        if let focusMinutes {
            self.focusMinutes = max(1, min(180, focusMinutes))
        }
        if let breakMinutes {
            self.breakMinutes = max(1, min(60, breakMinutes))
        }
        if !isRunning {
            remainingSeconds = phaseSeconds
        }

        guard usesRemoteAPI else { return }
        Task {
            do {
                let state = try await api.updatePomodoroSettings(
                    focusMinutes: focusMinutes.map { max(1, min(180, $0)) },
                    breakMinutes: breakMinutes.map { max(1, min(60, $0)) }
                )
                apply(state, preserveRunningTick: isRunning)
            } catch {
                lastError = "Falha ao salvar duração"
            }
        }
    }

    private func apply(_ state: APIPomodoroState, preserveRunningTick: Bool = false) {
        let mapped = state.toDomain()
        phase = mapped.phase
        remainingSeconds = mapped.remainingSeconds
        isRunning = mapped.isRunning
        selectedTaskID = mapped.selectedTaskID
        completedFocusSessions = mapped.completedFocusSessions
        focusMinutes = mapped.focusMinutes
        breakMinutes = mapped.breakMinutes
        if !preserveRunningTick && !mapped.isRunning {
            stopLocalTick()
        }
    }

    private func startLocalTick(home: HomeViewModel? = nil) {
        stopLocalTick()
        tickTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { break }
                await MainActor.run {
                    self?.tick(home: home)
                }
            }
        }
    }

    private func stopLocalTick() {
        tickTask?.cancel()
        tickTask = nil
    }

    private func tick(home: HomeViewModel?) {
        guard isRunning else { return }
        guard remainingSeconds > 0 else {
            // Acabou o tempo (não toca ao pular manualmente).
            PomodoroBell.ring()
            if let home {
                skip(home: home)
            } else {
                pause()
            }
            return
        }
        remainingSeconds -= 1
    }

    private func completePhaseLocal(home: HomeViewModel) {
        isRunning = false
        switch phase {
        case .focus:
            completedFocusSessions += 1
            let taskTitle = selectedTaskID.flatMap { id in
                home.studyItems.first(where: { $0.id == id })?.title
            }
            home.recordFocusSession(taskTitle: taskTitle, minutes: focusMinutes)
            if let id = selectedTaskID,
               let item = home.studyItems.first(where: { $0.id == id }) {
                home.move(item, to: .done)
            }
            phase = .shortBreak
            remainingSeconds = breakMinutes * 60
        case .shortBreak:
            phase = .focus
            remainingSeconds = focusMinutes * 60
        }
    }
}

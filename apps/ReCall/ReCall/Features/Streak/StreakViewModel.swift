import Foundation
import Observation

@MainActor
@Observable
final class StreakViewModel {
    var goals: [StudyGoal]
    var draftTitle: String = ""
    var draftDetail: String = ""
    var draftTargetPerWeek: Int = 5
    var isCreating: Bool = false
    var editingGoalID: UUID?
    var usesRemoteAPI: Bool = false
    var statusMessage: String?
    /// Falha para o usuário (aviso flutuante na Home).
    var lastError: String?

    private let calendar: Calendar
    private let api: EstudosAPIClient

    init(calendar: Calendar = .current, api: EstudosAPIClient = EstudosAPIClient()) {
        self.calendar = calendar
        self.api = api
        self.goals = []
    }

    var activeGoals: [StudyGoal] {
        goals.filter { !$0.isArchived }.sorted { $0.createdAt > $1.createdAt }
    }

    var longestCurrentStreak: Int {
        activeGoals.map(\.currentStreak).max() ?? 0
    }

    var goalsHitToday: Int {
        activeGoals.filter { $0.isCompleted(on: .now, calendar: calendar) }.count
    }

    func goalsCompleted(on day: Date) -> [StudyGoal] {
        activeGoals.filter { $0.isCompleted(on: day, calendar: calendar) }
    }

    func loadFromAPI() async {
        do {
            let summary = try await api.fetchStreak()
            goals = summary.goals.map { $0.toDomain(calendar: calendar) }
            usesRemoteAPI = true
            statusMessage = "Streak · API"
        } catch {
            usesRemoteAPI = false
            goals = []
            lastError = "Sem conexão com o servidor: \(error.localizedDescription)"
        }
    }

    func beginCreate() {
        editingGoalID = nil
        draftTitle = ""
        draftDetail = ""
        draftTargetPerWeek = 5
        isCreating = true
    }

    func beginEdit(_ goal: StudyGoal) {
        editingGoalID = goal.id
        draftTitle = goal.title
        draftDetail = goal.detail
        draftTargetPerWeek = goal.targetPerWeek
        isCreating = true
    }

    func cancelDraft() {
        isCreating = false
        editingGoalID = nil
        draftTitle = ""
        draftDetail = ""
        draftTargetPerWeek = 5
    }

    @discardableResult
    func saveDraft() -> Bool {
        let title = draftTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return false }
        let detail = draftDetail.trimmingCharacters(in: .whitespacesAndNewlines)
        let target = draftTargetPerWeek
        let editingID = editingGoalID

        cancelDraft()

        guard usesRemoteAPI else {
            statusMessage = "Conecte a API para salvar metas."
            return false
        }

        Task {
            do {
                if let editingID {
                    let updated = try await api.updateGoal(
                        id: editingID,
                        title: title,
                        detail: detail,
                        targetPerWeek: target
                    )
                    upsert(updated.toDomain(calendar: calendar))
                } else {
                    let created = try await api.createGoal(
                        title: title,
                        detail: detail,
                        targetPerWeek: target
                    )
                    goals.insert(created.toDomain(calendar: calendar), at: 0)
                }
            } catch {
                lastError = "Falha ao salvar meta: \(error.localizedDescription)"
                await loadFromAPI()
            }
        }
        return true
    }

    func archive(_ goal: StudyGoal) {
        guard let index = goals.firstIndex(where: { $0.id == goal.id }) else { return }
        goals[index].isArchived = true

        guard usesRemoteAPI else { return }
        Task {
            do {
                let archived = try await api.archiveGoal(id: goal.id)
                upsert(archived.toDomain(calendar: calendar))
            } catch {
                lastError = "Falha ao arquivar: \(error.localizedDescription)"
                await loadFromAPI()
            }
        }
    }

    func toggleToday(_ goal: StudyGoal) {
        guard goals.contains(where: { $0.id == goal.id }) else { return }
        guard usesRemoteAPI else {
            statusMessage = "Conecte a API para marcar o dia."
            return
        }
        Task {
            do {
                let updated = try await api.toggleGoalToday(id: goal.id)
                upsert(updated.toDomain(calendar: calendar))
            } catch {
                lastError = "Falha ao marcar dia: \(error.localizedDescription)"
                await loadFromAPI()
            }
        }
    }

    private func upsert(_ goal: StudyGoal) {
        if let index = goals.firstIndex(where: { $0.id == goal.id }) {
            goals[index] = goal
        } else {
            goals.insert(goal, at: 0)
        }
    }

    private func recalculateStreak(at index: Int) {
        var streak = 0
        var cursor = calendar.startOfDay(for: .now)

        let todayComponents = calendar.dateComponents([.year, .month, .day], from: cursor)
        if !goals[index].completedDates.contains(todayComponents) {
            guard let yesterday = calendar.date(byAdding: .day, value: -1, to: cursor) else {
                goals[index].currentStreak = 0
                return
            }
            cursor = yesterday
        }

        while true {
            let components = calendar.dateComponents([.year, .month, .day], from: cursor)
            if goals[index].completedDates.contains(components) {
                streak += 1
                guard let previous = calendar.date(byAdding: .day, value: -1, to: cursor) else { break }
                cursor = previous
            } else {
                break
            }
        }

        goals[index].currentStreak = streak
        goals[index].bestStreak = max(goals[index].bestStreak, streak)
    }

}

import Foundation
import Observation

enum CardsScreen: Equatable {
    case library
    case session
}

@MainActor
@Observable
final class CardsViewModel {
    var notes: [StudyNote] = []
    var cards: [FlashCard] = []
    var screen: CardsScreen = .library
    var sessionQueue: [FlashCard] = []
    var sessionIndex: Int = 0
    var draftAnswer: String = ""
    var selectedOption: String?
    var lastResult: GradeResult?
    var showingFeedback: Bool = false
    var sessionCompletedCount: Int = 0
    var isLoading: Bool = false
    var isSubmitting: Bool = false
    var statusMessage: String?
    /// Erro ao enviar resposta na sessão (mostrado abaixo do ENVIAR).
    var submitError: String?
    var usesRemoteAPI: Bool = false
    var activeProviderLabel: String = "—"
    /// Ultimo nivel de dificuldade gerado (1–5), se veio da API.
    var lastPackDifficulty: Int?

    private let api: EstudosAPIClient
    private let settings: AppSettings

    init(api: EstudosAPIClient = EstudosAPIClient(), settings: AppSettings = .shared) {
        self.api = api
        self.settings = settings
        self.notes = []
        self.cards = []
    }

    var openCount: Int { cards.filter { $0.kind == .open }.count }
    var closedCount: Int { cards.filter { $0.kind == .closed }.count }

    var dueCards: [FlashCard] {
        cards.filter(\.isDue).sorted { lhs, rhs in
            if lhs.kind != rhs.kind {
                return lhs.kind == .open && rhs.kind == .closed
            }
            return lhs.dueDate < rhs.dueDate
        }
    }

    var currentCard: FlashCard? {
        guard sessionIndex < sessionQueue.count else { return nil }
        return sessionQueue[sessionIndex]
    }

    var sessionProgressLabel: String {
        guard !sessionQueue.isEmpty else { return "0/0" }
        return "\(min(sessionIndex + 1, sessionQueue.count))/\(sessionQueue.count)"
    }

    var packCompositionLabel: String {
        "\(LLMQuestionPack.openCount) abertas · \(LLMQuestionPack.closedCount) fechadas"
    }

    var isSessionFinished: Bool {
        screen == .session && sessionIndex >= sessionQueue.count
    }

    func loadFromAPI() async {
        isLoading = true
        statusMessage = nil
        defer { isLoading = false }

        do {
            _ = try await api.health()
            let library = try await api.fetchLibrary()
            notes = library.notes.map { $0.toDomain() }
            cards = library.cards.map { $0.toDomain() }
            usesRemoteAPI = true

            if let status = try? await api.fetchLLMStatus() {
                activeProviderLabel = status.fallbackToMock
                    ? "\(status.active) → mock"
                    : status.active
                if status.active != settings.llmProvider {
                    _ = try? await api.setLLMProvider(settings.llmProvider)
                    if let refreshed = try? await api.fetchLLMStatus() {
                        activeProviderLabel = refreshed.fallbackToMock
                            ? "\(refreshed.active) → mock"
                            : refreshed.active
                    }
                }
            }
            statusMessage = "API · \(activeProviderLabel)"
        } catch {
            usesRemoteAPI = false
            notes = []
            cards = []
            activeProviderLabel = "—"
            statusMessage = "API indisponivel: \(error.localizedDescription)"
        }
    }

    func generateRemotePack(dayFolder: String? = nil) async {
        isLoading = true
        statusMessage = nil
        defer { isLoading = false }

        let folder: String? = {
            if let dayFolder, !dayFolder.isEmpty { return dayFolder }
            let saved = settings.lastVaultDayFolder.trimmingCharacters(in: .whitespacesAndNewlines)
            return saved.isEmpty ? nil : saved
        }()

        do {
            let root = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let folder else {
                throw LocalVaultError.dayNotFound("(escolha um dia em Notas)")
            }
            guard !root.isEmpty else { throw LocalVaultError.vaultPathMissing }

            let pack = try await api.generatePackFromLocalDay(root: root, dayFolder: folder)
            usesRemoteAPI = true
            activeProviderLabel = pack.provider
            lastPackDifficulty = pack.difficulty
            settings.lastVaultDayFolder = folder

            if let library = try? await api.fetchLibrary() {
                notes = library.notes.map { $0.toDomain() }
                cards = library.cards.map { $0.toDomain() }
            } else {
                notes = [pack.note.toDomain()]
                cards = pack.cards.map { $0.toDomain() }
            }

            let level = pack.difficulty.map { "N\($0)/5 · " } ?? ""
            statusMessage = "Pacote \(level)dia \(folder) via \(pack.provider) · \(pack.model)"
        } catch {
            statusMessage = "Falha ao gerar pacote: \(error.localizedDescription)"
        }
    }

    /// Starts the standard LLM pack session: 3 open + 2 closed.
    func startPackSession() {
        Task { await startPackSessionAsync() }
    }

    func startPackSessionAsync() async {
        guard usesRemoteAPI else {
            statusMessage = "Conecte a API para iniciar a sessao."
            return
        }
        do {
            let queue = try await api.fetchSessionQueue()
            let mapped = queue.cards.map { $0.toDomain() }
            guard !mapped.isEmpty else {
                statusMessage = "Nenhum card devido na API."
                return
            }
            beginSession(with: mapped)
        } catch {
            statusMessage = "Fila remota falhou: \(error.localizedDescription)"
        }
    }

    func startSession(dueOnly: Bool = true) {
        if dueOnly {
            startPackSession()
            return
        }
        beginSession(with: cards)
    }

    func exitSession() {
        screen = .library
        sessionQueue = []
        sessionIndex = 0
        draftAnswer = ""
        selectedOption = nil
        lastResult = nil
        showingFeedback = false
    }

    func selectOption(_ option: String) {
        guard !showingFeedback, !isSubmitting else { return }
        selectedOption = option
        draftAnswer = option
    }

    func submitAnswer() {
        Task { await submitAnswerAsync() }
    }

    func submitAnswerAsync() async {
        guard let card = currentCard, !showingFeedback, !isSubmitting else { return }
        let answer = card.kind == .closed ? (selectedOption ?? "") : draftAnswer
        isSubmitting = true
        submitError = nil
        defer { isSubmitting = false }

        guard usesRemoteAPI else {
            statusMessage = "Conecte a API para corrigir."
            return
        }
        do {
            let outcome = try await api.answerCard(id: card.id, answer: answer)
            let scheduled = outcome.card.toDomain()
            upsert(scheduled)
            lastResult = outcome.result.toDomain()
            showingFeedback = true
            sessionCompletedCount += 1
            activeProviderLabel = outcome.provider
            statusMessage = "SRS · API (\(outcome.provider))"
        } catch {
            let reason = error.localizedDescription
            submitError = "Não consegui corrigir agora: \(reason)"
            statusMessage = submitError
        }
    }

    func advanceAfterFeedback() {
        guard showingFeedback else { return }
        showingFeedback = false
        lastResult = nil
        submitError = nil
        draftAnswer = ""
        selectedOption = nil
        sessionIndex += 1
    }

    private func beginSession(with queue: [FlashCard]) {
        guard !queue.isEmpty else { return }
        sessionQueue = queue
        sessionIndex = 0
        draftAnswer = ""
        selectedOption = nil
        lastResult = nil
        showingFeedback = false
        sessionCompletedCount = 0
        screen = .session
    }

    private func upsert(_ card: FlashCard) {
        if let index = cards.firstIndex(where: { $0.id == card.id }) {
            cards[index] = card
        } else {
            cards.append(card)
        }
        if let queueIndex = sessionQueue.firstIndex(where: { $0.id == card.id }) {
            sessionQueue[queueIndex] = card
        }
    }

}

import Foundation

enum EstudosAPIError: LocalizedError {
    case invalidURL
    case http(Int, String)
    case decoding(Error)
    case emptyBody

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "URL da API invalida."
        case .http(_, let body):
            return Self.apiMessage(from: body) ?? "Não foi possível falar com o servidor."
        case .decoding(let err):
            return "JSON invalido: \(err.localizedDescription)"
        case .emptyBody:
            return "Resposta vazia da API."
        }
    }

    /// Extrai `error.message` do envelope da API, se existir.
    static func apiMessage(from body: String) -> String? {
        guard let data = body.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let error = json["error"] as? [String: Any],
              let message = error["message"] as? String,
              !message.isEmpty
        else { return nil }
        return message
    }
}

// MARK: - IDs

extension UUID {
    /// A API guarda UUIDs em minúsculas; `uuidString` do Swift é maiúsculo (→ 404).
    var apiID: String { uuidString.lowercased() }
}

// MARK: - Auth

struct APIAuthUser: Decodable {
    var id: String
    var email: String
}

struct APIAuthSession: Decodable {
    var user: APIAuthUser
    var accessToken: String
    var refreshToken: String
    var expiresIn: Int
}

struct APIAuthTokens: Decodable {
    var accessToken: String
    var refreshToken: String
    var expiresIn: Int
}

struct APIMeResponse: Decodable {
    var user: APIAuthUser
}

// MARK: - Cards / LLM / Vault

struct APICardsLibrary: Decodable {
    var packComposition: String
    var notes: [APIStudyNote]
    var cards: [APIFlashCard]
    var dueCount: Int
}

struct APIStudyNote: Decodable, Identifiable {
    var id: UUID
    var title: String
    var body: String
    var sourcePath: String
    var dayFolder: String
}

struct APIFlashCard: Decodable, Identifiable {
    var id: UUID
    var kind: String
    var question: String
    var referenceAnswer: String?
    var options: [String]
    var noteId: UUID?
    var sourcePath: String
    var intervalDays: Int
    var ease: Double
    var repetitions: Int
    var dueDate: Date
    var lastReviewedAt: Date?
    var lastUserAnswer: String?
    var lastFeedback: String?
    var queue: String?
    var learningStep: Int?
    var lapses: Int?
}

struct APICardsList: Decodable {
    var packComposition: String
    var cards: [APIFlashCard]
}

struct APIGeneratePackResponse: Decodable {
    var packComposition: String
    var cards: [APIFlashCard]
    var note: APIStudyNote
    var provider: String
    var model: String
    /// 1–5: sobe a cada pacote da mesma pasta/origem.
    var difficulty: Int?
    var source: String?
}

struct APIAnswerResponse: Decodable {
    var result: APIGradeResult
    var card: APIFlashCard
    var provider: String
}

struct APIGradeResult: Decodable {
    var grade: String
    var feedback: String
}

struct APILLMStatus: Decodable {
    var active: String
    var fallbackToMock: Bool
    var defaultProductProvider: String
    var model: String?
    var providers: [APILLMProviderRow]
}

struct APILLMProviderRow: Decodable, Identifiable {
    var id: String
    var name: String
    var envKey: String
    var defaultModel: String
    var configured: Bool
    var selected: Bool
    /// runtime = Keychain inject; env = .env; none = ausente
    var keySource: String?
    /// Modelo efetivo do provider (escolha do app ou default).
    var model: String?
}

struct APILLMModel: Decodable, Identifiable, Hashable {
    var id: String
    var name: String
}

struct APILLMConnectResult: Decodable {
    var ok: Bool
    var reason: String?
    var models: [APILLMModel]
}

struct APILLMModelList: Decodable {
    var provider: String
    var models: [APILLMModel]
}

struct APIVaultStatus: Decodable {
    var configured: Bool
    var rootPath: String?
    var exists: Bool
    var readable: Bool
    var dayFolderCount: Int
    var rootMarkdownCount: Int
    var error: String?
}

struct APIVaultDay: Decodable, Identifiable {
    var folder: String
    var markdownCount: Int
    var id: String { folder }
}

struct APIVaultDaysResponse: Decodable {
    var rootPath: String
    var days: [APIVaultDay]
}

struct APIVaultFile: Decodable, Identifiable {
    var name: String
    var relativePath: String
    var sizeBytes: Int
    var modifiedAt: Date?
    var preview: String
    var id: String { relativePath }
}

struct APIVaultFilesResponse: Decodable {
    var dayFolder: String?
    var files: [APIVaultFile]
}

struct APIVaultNote: Decodable {
    var name: String
    var relativePath: String
    var dayFolder: String?
    var content: String
    var sizeBytes: Int
}

// MARK: - Home

struct APIHomeDashboard: Decodable {
    var monthTitle: String
    var monthGoal: APIMonthGoal
    var calendarDays: [APICalendarDay]
    var planProgressLabel: String
    var planEntries: [APIPlanEntry]
    var studyItems: [APIStudyItem]
}

struct APIMonthGoal: Decodable {
    var studiedDays: Int
    var elapsedDays: Int
    var percent: Double?
    var summaryLabel: String?
}

struct APICalendarDay: Decodable {
    var date: String
    var dayNumber: Int
    var status: String
    var inCurrentMonth: Bool
}

struct APIStudyItem: Decodable, Identifiable {
    var id: UUID
    var title: String
    var detail: String
    var column: String
}

struct APIPlanEntry: Decodable, Identifiable {
    var id: UUID
    var title: String
    var subtitle: String
    var kind: String
    var timeRange: String?
    var isCollapsedGroup: Bool
    var collapsedCount: Int?
}

struct APIOkResponse: Decodable {
    var ok: Bool
}

struct APIDayDetail: Decodable {
    var date: String
    var dayFolder: String?
    var entries: [APIDayEvent]
    var completedGoals: [APIDayGoal]
    var vaultNotes: [APIDayVaultNote]
    var focusSessions: Int
    var focusMinutes: Int
}

struct APIDayEvent: Decodable, Identifiable {
    var id: UUID
    var kind: String
    var title: String
    var detail: String
    var createdAt: Date
}

struct APIDayGoal: Decodable, Identifiable {
    var id: UUID
    var title: String
    var detail: String
}

struct APIDayVaultNote: Decodable, Identifiable {
    var name: String
    var relativePath: String
    var preview: String
    var id: String { relativePath }
}

// MARK: - Streak

struct APIStreakSummary: Decodable {
    var longestCurrentStreak: Int
    var goalsHitToday: Int
    var activeCount: Int
    var goals: [APIStudyGoal]
}

struct APIStudyGoal: Decodable, Identifiable {
    var id: UUID
    var title: String
    var detail: String
    var targetPerWeek: Int
    var currentStreak: Int
    var bestStreak: Int
    var completedDates: [String]
    var createdAt: Date
    var isArchived: Bool
    var completedToday: Bool
}

// MARK: - Pomodoro

struct APIPomodoroSettings: Decodable {
    var focusMinutes: Int
    var breakMinutes: Int
}

struct APIPomodoroState: Decodable {
    var phase: String
    var remainingSeconds: Int
    var totalSeconds: Int
    var isRunning: Bool
    var selectedTaskId: UUID?
    var completedFocusSessions: Int
    var settings: APIPomodoroSettings
    var endsAt: Date?
    var displayTime: String
}

// MARK: - Client

@MainActor
final class EstudosAPIClient {
    private let settings: AppSettings
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    init(settings: AppSettings = .shared, session: URLSession = .shared) {
        self.settings = settings
        self.session = session
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let value = try container.decode(String.self)
            let fractional = ISO8601DateFormatter()
            fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let plain = ISO8601DateFormatter()
            plain.formatOptions = [.withInternetDateTime]
            if let date = fractional.date(from: value) ?? plain.date(from: value) {
                return date
            }
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Invalid ISO8601 date: \(value)"
            )
        }
        self.decoder = decoder
        self.encoder = JSONEncoder()
    }

    // MARK: Auth

    func register(email: String, senha: String) async throws -> APIAuthSession {
        try await postPublic("/api/auth/registrar", body: ["email": email, "senha": senha])
    }

    func login(email: String, senha: String) async throws -> APIAuthSession {
        try await postPublic("/api/auth/login", body: ["email": email, "senha": senha])
    }

    func refreshSession(refreshToken: String) async throws -> APIAuthTokens {
        try await postPublic("/api/auth/refresh", body: ["refreshToken": refreshToken])
    }

    func logout(refreshToken: String) async throws {
        try await postPublicNoContent("/api/auth/logout", body: ["refreshToken": refreshToken])
    }

    func fetchMe() async throws -> APIMeResponse {
        try await get("/api/auth/me")
    }

    // MARK: Cards / LLM

    func fetchLibrary() async throws -> APICardsLibrary {
        try await get("/api/cards")
    }

    func fetchSessionQueue() async throws -> APICardsList {
        try await get("/api/cards/session/queue")
    }

    func generatePack(title: String? = nil, body: String? = nil, dayFolder: String? = nil) async throws -> APIGeneratePackResponse {
        var payload: [String: String] = [:]
        if let title { payload["title"] = title }
        if let body { payload["body"] = body }
        if let dayFolder { payload["dayFolder"] = dayFolder }
        return try await post("/api/cards/packs", body: payload)
    }

    /// Lê o dia no disco do Mac e envia o markdown para a API (VPS não tem o vault).
    func generatePackFromLocalDay(root: String, dayFolder: String) async throws -> APIGeneratePackResponse {
        let day = try LocalVaultReader.concatDayMarkdown(root: root, dayFolder: dayFolder)
        return try await generatePack(title: day.title, body: day.body, dayFolder: day.dayFolder)
    }

    func answerCard(id: UUID, answer: String) async throws -> APIAnswerResponse {
        try await post("/api/cards/\(id.apiID)/answer", body: ["answer": answer])
    }

    func fetchLLMStatus() async throws -> APILLMStatus {
        try await get("/api/llm/providers")
    }

    func setLLMProvider(_ provider: String) async throws -> APILLMStatus {
        try await post("/api/llm/provider", body: ["provider": provider])
    }

    /// Injecta key na API (RAM). Valor vem do Keychain — não logar.
    func setLLMKey(provider: String, apiKey: String) async throws -> APILLMStatus {
        struct Body: Encodable {
            var provider: String
            var apiKey: String
        }
        return try await post("/api/llm/keys", body: Body(provider: provider, apiKey: apiKey))
    }

    func clearLLMKey(provider: String) async throws -> APILLMStatus {
        try await delete("/api/llm/keys", body: ["provider": provider])
    }

    /// Se o Keychain tiver key para o provider, injecta na API local.
    @discardableResult
    func syncLLMKeyFromKeychain(provider: String) async throws -> APILLMStatus? {
        guard provider != "mock",
              let key = try KeychainStore.loadLLMKey(provider: provider) else {
            return nil
        }
        return try await setLLMKey(provider: provider, apiKey: key)
    }

    /// Troca o modelo do provider na API (nil/vazio = default do catálogo).
    func setLLMModel(provider: String, model: String?) async throws -> APILLMStatus {
        struct Body: Encodable {
            var provider: String
            var model: String?
        }
        let trimmed = model?.trimmingCharacters(in: .whitespacesAndNewlines)
        return try await post(
            "/api/llm/model",
            body: Body(provider: provider, model: (trimmed?.isEmpty ?? true) ? nil : trimmed)
        )
    }

    /// Valida a key no provider (via API), ativa o provider e devolve os modelos.
    func connectLLM(provider: String, apiKey: String) async throws -> APILLMConnectResult {
        struct Body: Encodable {
            var provider: String
            var apiKey: String
        }
        return try await post("/api/llm/connect", body: Body(provider: provider, apiKey: apiKey))
    }

    func fetchLLMModels(provider: String) async throws -> [APILLMModel] {
        let encoded = provider.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? provider
        let list: APILLMModelList = try await get("/api/llm/models?provider=\(encoded)")
        return list.models
    }

    /// Envia key (Keychain) + modelo escolhido para a API.
    @discardableResult
    func syncLLMSettings(provider: String, model: String?) async throws -> APILLMStatus? {
        let keyStatus = try await syncLLMKeyFromKeychain(provider: provider)
        guard provider != "mock" else { return keyStatus }
        return try await setLLMModel(provider: provider, model: model)
    }

    func health() async throws -> Bool {
        struct Health: Decodable { var ok: Bool }
        let h: Health = try await get("/health")
        return h.ok
    }

    // MARK: Vault

    func fetchVaultStatus() async throws -> APIVaultStatus {
        try await get("/api/vault/status")
    }

    func setVaultRoot(_ rootPath: String) async throws -> APIVaultStatus {
        try await patch("/api/vault/root", body: ["rootPath": rootPath])
    }

    func fetchVaultDays() async throws -> APIVaultDaysResponse {
        try await get("/api/vault/days")
    }

    func fetchVaultRootFiles() async throws -> APIVaultFilesResponse {
        try await get("/api/vault/files")
    }

    func fetchVaultDayFiles(day: String) async throws -> APIVaultFilesResponse {
        try await get("/api/vault/days/\(day)/files")
    }

    func fetchVaultNote(path relativePath: String) async throws -> APIVaultNote {
        let encoded = relativePath.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? relativePath
        return try await get("/api/vault/note?path=\(encoded)")
    }

    // MARK: Home

    func fetchHome(year: Int? = nil, month: Int? = nil) async throws -> APIHomeDashboard {
        var path = "/api/home"
        var query: [String] = []
        if let year { query.append("year=\(year)") }
        if let month { query.append("month=\(month)") }
        if !query.isEmpty {
            path += "?" + query.joined(separator: "&")
        }
        return try await get(path)
    }

    func createStudyItem(title: String, detail: String, column: StudyColumn) async throws -> APIStudyItem {
        try await post(
            "/api/home/kanban",
            body: [
                "title": title,
                "detail": detail,
                "column": column.apiValue,
            ]
        )
    }

    func updateStudyItem(
        id: UUID,
        title: String? = nil,
        detail: String? = nil,
        column: StudyColumn? = nil
    ) async throws -> APIStudyItem {
        var payload: [String: String] = [:]
        if let title { payload["title"] = title }
        if let detail { payload["detail"] = detail }
        if let column { payload["column"] = column.apiValue }
        return try await patch("/api/home/kanban/\(id.apiID)", body: payload)
    }

    func moveStudyItem(id: UUID, column: StudyColumn) async throws -> APIStudyItem {
        try await updateStudyItem(id: id, column: column)
    }

    func deleteStudyItem(id: UUID) async throws {
        let _: APIOkResponse = try await delete("/api/home/kanban/\(id.apiID)")
    }

    func fetchDayDetail(date: String) async throws -> APIDayDetail {
        try await get("/api/home/day/\(date)")
    }

    // MARK: Streak

    func fetchStreak() async throws -> APIStreakSummary {
        try await get("/api/streak")
    }

    func createGoal(title: String, detail: String, targetPerWeek: Int) async throws -> APIStudyGoal {
        struct Body: Encodable {
            var title: String
            var detail: String
            var targetPerWeek: Int
        }
        return try await post(
            "/api/streak/goals",
            body: Body(title: title, detail: detail, targetPerWeek: targetPerWeek)
        )
    }

    func updateGoal(
        id: UUID,
        title: String? = nil,
        detail: String? = nil,
        targetPerWeek: Int? = nil
    ) async throws -> APIStudyGoal {
        struct Body: Encodable {
            var title: String?
            var detail: String?
            var targetPerWeek: Int?
        }
        return try await patch(
            "/api/streak/goals/\(id.apiID)",
            body: Body(title: title, detail: detail, targetPerWeek: targetPerWeek)
        )
    }

    func archiveGoal(id: UUID) async throws -> APIStudyGoal {
        try await postEmpty("/api/streak/goals/\(id.apiID)/archive")
    }

    func toggleGoalToday(id: UUID) async throws -> APIStudyGoal {
        try await postEmpty("/api/streak/goals/\(id.apiID)/toggle-today")
    }

    // MARK: Pomodoro

    func fetchPomodoro() async throws -> APIPomodoroState {
        try await get("/api/pomodoro")
    }

    func updatePomodoroSettings(focusMinutes: Int? = nil, breakMinutes: Int? = nil) async throws -> APIPomodoroState {
        struct Body: Encodable {
            var focusMinutes: Int?
            var breakMinutes: Int?
        }
        return try await patch(
            "/api/pomodoro/settings",
            body: Body(focusMinutes: focusMinutes, breakMinutes: breakMinutes)
        )
    }

    func selectPomodoroTask(_ taskId: UUID?) async throws -> APIPomodoroState {
        struct Body: Encodable {
            var taskId: String?
        }
        return try await post("/api/pomodoro/select-task", body: Body(taskId: taskId?.apiID))
    }

    func setPomodoroPhase(_ phase: String) async throws -> APIPomodoroState {
        try await post("/api/pomodoro/phase", body: ["phase": phase])
    }

    func startPomodoro() async throws -> APIPomodoroState {
        try await postEmpty("/api/pomodoro/start")
    }

    func pausePomodoro() async throws -> APIPomodoroState {
        try await postEmpty("/api/pomodoro/pause")
    }

    func resetPomodoro() async throws -> APIPomodoroState {
        try await postEmpty("/api/pomodoro/reset")
    }

    func skipPomodoro() async throws -> APIPomodoroState {
        try await postEmpty("/api/pomodoro/skip")
    }

    // MARK: HTTP

    private func get<T: Decodable>(_ path: String) async throws -> T {
        let request = try await makeRequest(path: path, method: "GET", body: Optional<Data>.none, authorized: true)
        return try await send(request, allowRefreshRetry: true)
    }

    private func post<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        let data = try encoder.encode(body)
        let request = try await makeRequest(path: path, method: "POST", body: data, authorized: true)
        return try await send(request, allowRefreshRetry: true)
    }

    private func postPublic<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        let data = try encoder.encode(body)
        let request = try await makeRequest(path: path, method: "POST", body: data, authorized: false)
        return try await send(request, allowRefreshRetry: false)
    }

    private func postPublicNoContent<B: Encodable>(_ path: String, body: B) async throws {
        let data = try encoder.encode(body)
        let request = try await makeRequest(path: path, method: "POST", body: data, authorized: false)
        try await sendNoContent(request)
    }

    private func postEmpty<T: Decodable>(_ path: String) async throws -> T {
        let request = try await makeRequest(path: path, method: "POST", body: Data(), authorized: true)
        var mutable = request
        mutable.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return try await send(mutable, allowRefreshRetry: true)
    }

    private func patch<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        let data = try encoder.encode(body)
        let request = try await makeRequest(path: path, method: "PATCH", body: data, authorized: true)
        return try await send(request, allowRefreshRetry: true)
    }

    private func delete<T: Decodable>(_ path: String) async throws -> T {
        let request = try await makeRequest(path: path, method: "DELETE", body: Optional<Data>.none, authorized: true)
        return try await send(request, allowRefreshRetry: true)
    }

    private func delete<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        let data = try encoder.encode(body)
        let request = try await makeRequest(path: path, method: "DELETE", body: data, authorized: true)
        return try await send(request, allowRefreshRetry: true)
    }

    private func makeRequest(
        path: String,
        method: String,
        body: Data?,
        authorized: Bool
    ) async throws -> URLRequest {
        guard let url = URL(string: path, relativeTo: settings.apiBaseURLValue)?.absoluteURL else {
            throw EstudosAPIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if authorized, let token = KeychainStore.loadAuthAccessToken() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        request.timeoutInterval = 60
        return request
    }

    private func send<T: Decodable>(_ request: URLRequest, allowRefreshRetry: Bool) async throws -> T {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw EstudosAPIError.emptyBody
        }

        if http.statusCode == 401, allowRefreshRetry {
            if let retried: T = try await retryAfterRefresh(request) {
                return retried
            }
        }

        guard (200..<300).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? ""
            throw EstudosAPIError.http(http.statusCode, text)
        }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw EstudosAPIError.decoding(error)
        }
    }

    private func sendNoContent(_ request: URLRequest) async throws {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw EstudosAPIError.emptyBody
        }
        guard (200..<300).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? ""
            throw EstudosAPIError.http(http.statusCode, text)
        }
    }

    private func retryAfterRefresh<T: Decodable>(_ request: URLRequest) async throws -> T? {
        do {
            let token = try await AuthSession.shared.refreshedAccessToken()
            var retry = request
            retry.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            let (data, response) = try await session.data(for: retry)
            guard let http = response as? HTTPURLResponse else {
                throw EstudosAPIError.emptyBody
            }
            guard (200..<300).contains(http.statusCode) else {
                if http.statusCode == 401 {
                    await AuthSession.shared.clearLocalSession()
                }
                let text = String(data: data, encoding: .utf8) ?? ""
                throw EstudosAPIError.http(http.statusCode, text)
            }
            return try decoder.decode(T.self, from: data)
        } catch {
            await AuthSession.shared.clearLocalSession()
            throw error
        }
    }
}

// MARK: - Domain mappers

enum DayKeyFormatter {
    static let shared: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    static func date(from key: String) -> Date? {
        shared.date(from: key)
    }

    static func components(from key: String, calendar: Calendar = .current) -> DateComponents? {
        guard let date = date(from: key) else { return nil }
        return calendar.dateComponents([.year, .month, .day], from: date)
    }
}

extension APIFlashCard {
    func toDomain() -> FlashCard {
        FlashCard(
            id: id,
            kind: QuestionKind(apiValue: kind) ?? .open,
            question: question,
            referenceAnswer: referenceAnswer ?? "",
            options: options,
            noteID: noteId,
            sourcePath: sourcePath,
            intervalDays: intervalDays,
            ease: ease,
            repetitions: repetitions,
            dueDate: dueDate,
            lastReviewedAt: lastReviewedAt,
            lastUserAnswer: lastUserAnswer,
            lastFeedback: lastFeedback,
            queue: CardQueue(rawValue: queue ?? ""),
            learningStep: learningStep ?? 0,
            lapses: lapses ?? 0
        )
    }
}

extension APIStudyNote {
    func toDomain() -> StudyNote {
        StudyNote(
            id: id,
            title: title,
            body: body,
            sourcePath: sourcePath,
            dayFolder: dayFolder
        )
    }
}

extension APIGradeResult {
    func toDomain() -> GradeResult {
        GradeResult(
            grade: ReviewGrade(apiValue: grade) ?? .again,
            feedback: feedback
        )
    }
}

extension APIHomeDashboard {
    func toDomain(calendar: Calendar = .current) -> (
        monthTitle: String,
        monthGoal: MonthGoal,
        calendarDays: [CalendarDay],
        planProgressLabel: String,
        planEntries: [PlanEntry],
        studyItems: [StudyItem]
    ) {
        (
            monthTitle: monthTitle,
            monthGoal: monthGoal.toDomain(),
            calendarDays: calendarDays.compactMap { $0.toDomain(calendar: calendar) },
            planProgressLabel: planProgressLabel,
            planEntries: planEntries.map { $0.toDomain() },
            studyItems: studyItems.compactMap { $0.toDomain() }
        )
    }
}

extension APIMonthGoal {
    func toDomain() -> MonthGoal {
        MonthGoal(studiedDays: studiedDays, elapsedDays: max(elapsedDays, 1))
    }
}

extension APICalendarDay {
    func toDomain(calendar: Calendar = .current) -> CalendarDay? {
        guard let date = DayKeyFormatter.date(from: date) else { return nil }
        let status: DayStatus
        switch self.status.lowercased() {
        case "studied": status = .studied
        case "missed": status = .missed
        case "today": status = .today
        default: status = .empty
        }
        return CalendarDay(
            id: calendar.startOfDay(for: date),
            dayNumber: dayNumber,
            status: status,
            inCurrentMonth: inCurrentMonth
        )
    }
}

extension APIStudyItem {
    func toDomain() -> StudyItem? {
        guard let column = StudyColumn(apiValue: column) else { return nil }
        return StudyItem(id: id, title: title, detail: detail, column: column)
    }
}

extension APIPlanEntry {
    func toDomain() -> PlanEntry {
        PlanEntry(
            id: id,
            title: title,
            subtitle: subtitle,
            kind: PlanEntryKind(rawValue: kind) ?? .bloco,
            timeRange: timeRange,
            isCollapsedGroup: isCollapsedGroup,
            collapsedCount: collapsedCount
        )
    }
}

extension APIStudyGoal {
    func toDomain(calendar: Calendar = .current) -> StudyGoal {
        let dates = Set(completedDates.compactMap { DayKeyFormatter.components(from: $0, calendar: calendar) })
        return StudyGoal(
            id: id,
            title: title,
            detail: detail,
            targetPerWeek: targetPerWeek,
            currentStreak: currentStreak,
            bestStreak: bestStreak,
            completedDates: dates,
            createdAt: createdAt,
            isArchived: isArchived
        )
    }
}

extension APIDayDetail {
    func toDomain(calendar: Calendar = .current) -> (
        dayStart: Date,
        log: DayLog,
        completedGoals: [StudyGoal],
        vaultNoteCount: Int
    )? {
        guard let date = DayKeyFormatter.date(from: date) else { return nil }
        let dayStart = calendar.startOfDay(for: date)

        var mapped = entries.compactMap { event -> DayLogEntry? in
            guard let kind = DayLogKind(rawValue: event.kind) else { return nil }
            return DayLogEntry(
                id: event.id,
                kind: kind,
                title: event.title,
                detail: event.detail
            )
        }

        for note in vaultNotes {
            mapped.append(
                DayLogEntry(
                    kind: .note,
                    title: note.name,
                    detail: note.preview.isEmpty ? (dayFolder ?? note.relativePath) : note.preview
                )
            )
        }

        let log = DayLog(
            dayStart: dayStart,
            entries: mapped,
            focusSessions: focusSessions,
            focusMinutes: focusMinutes
        )

        let goals = completedGoals.map {
            StudyGoal(id: $0.id, title: $0.title, detail: $0.detail)
        }

        return (dayStart, log, goals, vaultNotes.count)
    }
}

extension APIPomodoroState {
    func toDomain() -> (
        phase: PomodoroPhase,
        remainingSeconds: Int,
        isRunning: Bool,
        selectedTaskID: UUID?,
        completedFocusSessions: Int,
        focusMinutes: Int,
        breakMinutes: Int
    ) {
        let mappedPhase: PomodoroPhase = phase.lowercased() == "shortbreak" ? .shortBreak : .focus
        return (
            phase: mappedPhase,
            remainingSeconds: remainingSeconds,
            isRunning: isRunning,
            selectedTaskID: selectedTaskId,
            completedFocusSessions: completedFocusSessions,
            focusMinutes: settings.focusMinutes,
            breakMinutes: settings.breakMinutes
        )
    }
}

extension QuestionKind {
    init?(apiValue: String) {
        switch apiValue.lowercased() {
        case "open", "aberta": self = .open
        case "closed", "fechada": self = .closed
        default: return nil
        }
    }
}

extension ReviewGrade {
    init?(apiValue: String) {
        switch apiValue.lowercased() {
        case "again", "errado": self = .again
        case "hard", "parcial": self = .hard
        case "good", "certo": self = .good
        case "easy", "facil", "fácil": self = .easy
        default: return nil
        }
    }
}

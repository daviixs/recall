import Foundation
import Observation

struct AuthUser: Equatable {
    var id: String
    var email: String
}

/// Sessão do usuário: tokens no Keychain + estado observável para o gate do app.
@MainActor
@Observable
final class AuthSession {
    static let shared = AuthSession()

    private enum DefaultsKeys {
        static let email = "authUserEmail"
        static let userId = "authUserId"
    }

    var user: AuthUser?
    var isBootstrapping = true
    var lastError: String?

    var isLoggedIn: Bool { user != nil }

    private let api = EstudosAPIClient()
    private var refreshTask: Task<String, Error>?

    private init() {}

    /// Restaura sessão a partir do refresh token (se houver).
    func bootstrap() async {
        isBootstrapping = true
        defer { isBootstrapping = false }

        guard KeychainStore.loadAuthRefreshToken() != nil else {
            clearLocalSession()
            return
        }

        do {
            _ = try await refreshedAccessToken()
            let me = try await api.fetchMe()
            apply(user: AuthUser(id: me.user.id, email: me.user.email))
            lastError = nil
        } catch {
            clearLocalSession()
            lastError = nil
        }
    }

    func login(email: String, password: String) async throws {
        let session = try await api.login(email: email, senha: password)
        try persist(session)
    }

    func register(email: String, password: String) async throws {
        let session = try await api.register(email: email, senha: password)
        try persist(session)
    }

    func logout() async {
        if let refresh = KeychainStore.loadAuthRefreshToken() {
            try? await api.logout(refreshToken: refresh)
        }
        clearLocalSession()
    }

    /// Renova access com o refresh; serializa chamadas concorrentes.
    func refreshedAccessToken() async throws -> String {
        if let refreshTask {
            return try await refreshTask.value
        }
        let task = Task<String, Error> { @MainActor in
            defer { self.refreshTask = nil }
            guard let refresh = KeychainStore.loadAuthRefreshToken() else {
                throw EstudosAPIError.http(401, "Sem sessão")
            }
            let pair = try await self.api.refreshSession(refreshToken: refresh)
            try KeychainStore.saveAuthAccessToken(pair.accessToken)
            try KeychainStore.saveAuthRefreshToken(pair.refreshToken)
            return pair.accessToken
        }
        refreshTask = task
        return try await task.value
    }

    func clearLocalSession() {
        KeychainStore.deleteAuthTokens()
        UserDefaults.standard.removeObject(forKey: DefaultsKeys.email)
        UserDefaults.standard.removeObject(forKey: DefaultsKeys.userId)
        user = nil
    }

    private func persist(_ session: APIAuthSession) throws {
        try KeychainStore.saveAuthAccessToken(session.accessToken)
        try KeychainStore.saveAuthRefreshToken(session.refreshToken)
        apply(user: AuthUser(id: session.user.id, email: session.user.email))
        lastError = nil
    }

    private func apply(user: AuthUser) {
        self.user = user
        UserDefaults.standard.set(user.email, forKey: DefaultsKeys.email)
        UserDefaults.standard.set(user.id, forKey: DefaultsKeys.userId)
    }
}

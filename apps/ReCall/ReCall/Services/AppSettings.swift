import Foundation
import Observation

@MainActor
@Observable
final class AppSettings {
    static let shared = AppSettings()

    private enum Keys {
        static let apiBaseURL = "apiBaseURL"
        static let llmProvider = "llmProvider"
        static let llmModels = "llmModels"
        static let vaultPath = "vaultPath"
        static let lastVaultDayFolder = "lastVaultDayFolder"
        static let hasCompletedTabTour = "hasCompletedTabTour"
    }

    /// URL da API fixa (não editável na UI).
    let apiBaseURL: String = AppSettings.defaultAPIBaseURL

    /// Provider preferido (enviado ao backend). Default de produto: openrouter.
    var llmProvider: String {
        didSet { UserDefaults.standard.set(llmProvider, forKey: Keys.llmProvider) }
    }

    /// Modelo escolhido por provider (vazio = default do catálogo).
    var llmModels: [String: String] {
        didSet { UserDefaults.standard.set(llmModels, forKey: Keys.llmModels) }
    }

    func llmModel(for provider: String) -> String? {
        let value = llmModels[provider]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return value.isEmpty ? nil : value
    }

    /// Raiz local do vault (cada usuario escolhe a pasta no Mac). Nao vai para o git.
    var vaultPath: String {
        didSet { UserDefaults.standard.set(vaultPath, forKey: Keys.vaultPath) }
    }

    /// Ultima pasta do dia usada para gerar pacote LLM.
    var lastVaultDayFolder: String {
        didSet { UserDefaults.standard.set(lastVaultDayFolder, forKey: Keys.lastVaultDayFolder) }
    }

    /// Tour das abas é por conta: cada usuário novo vê o tour no 1º acesso.
    func hasCompletedTabTour(userId: String) -> Bool {
        UserDefaults.standard.bool(forKey: Self.tabTourKey(userId))
    }

    func markTabTourCompleted(userId: String) {
        UserDefaults.standard.set(true, forKey: Self.tabTourKey(userId))
    }

    private static func tabTourKey(_ userId: String) -> String {
        "\(Keys.hasCompletedTabTour).\(userId)"
    }

    static let defaultAPIBaseURL = "https://api.recall.davixs.com.br"

    var apiBaseURLValue: URL {
        URL(string: apiBaseURL.trimmingCharacters(in: .whitespacesAndNewlines))
            ?? URL(string: Self.defaultAPIBaseURL)!
    }

    private init() {
        let defaults = UserDefaults.standard
        // Limpa override antigo salvo quando o campo existia nos Ajustes.
        defaults.removeObject(forKey: Keys.apiBaseURL)
        self.llmProvider = defaults.string(forKey: Keys.llmProvider) ?? "openrouter"
        self.llmModels = (defaults.dictionary(forKey: Keys.llmModels) as? [String: String]) ?? [:]
        self.vaultPath = defaults.string(forKey: Keys.vaultPath) ?? ""
        self.lastVaultDayFolder = defaults.string(forKey: Keys.lastVaultDayFolder) ?? ""
        // Flag antiga era global (por Mac); agora é por usuário.
        defaults.removeObject(forKey: Keys.hasCompletedTabTour)
    }
}

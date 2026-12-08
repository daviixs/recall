import AppKit
import SwiftUI

struct SettingsView: View {
    @Bindable var settings: AppSettings
    var onRestartTabTour: (() -> Void)? = nil

    /// Estado da conexão com o provider de IA.
    private enum Connection: Equatable {
        case idle
        case connecting
        case connected
        case failed(String)
    }

    @State private var connection: Connection = .idle
    @State private var draftKey = ""
    @State private var keychainHasKey = false
    @State private var editingKey = false
    @State private var models: [APILLMModel] = []
    @State private var modelSearch = ""
    @State private var modelMessage: String?
    @State private var applyingModel = false
    @State private var isLoggingOut = false

    private let api = EstudosAPIClient()
    private var auth: AuthSession { AuthSession.shared }

    private let providerChoices = [
        "openrouter",
        "openai",
        "anthropic",
        "google",
        "groq",
        "deepseek",
        "mistral",
        "opencode"
    ]

    private static let successInk = Color(hex: 0x3DD68C)
    private static let errorInk = Color(hex: 0xFF6B6B)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header

                sectionCard(title: "Conta") {
                    Text(auth.user?.email ?? "—")
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.textPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(fieldBackground)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .stroke(Theme.hairline, lineWidth: 1)
                        )

                    primaryButton(isLoggingOut ? "SAINDO…" : "SAIR DA CONTA", disabled: isLoggingOut) {
                        isLoggingOut = true
                        Task {
                            await auth.logout()
                            isLoggingOut = false
                        }
                    }
                }

                sectionCard(title: "Pasta Estudos") {
                    HStack(spacing: 10) {
                        Text(settings.vaultPath.isEmpty ? "Nenhuma pasta selecionada" : settings.vaultPath)
                            .font(Theme.bodyFont)
                            .foregroundStyle(settings.vaultPath.isEmpty ? Theme.muted : Theme.textPrimary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(fieldBackground)
                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .stroke(Theme.hairline, lineWidth: 1)
                            )
                        primaryButton("ESCOLHER PASTA", disabled: false) {
                            pickStudyFolder()
                        }
                    }
                }

                sectionCard(title: "Inteligência artificial") {
                    step(1, "Escolha o provider")
                    Picker("Provider", selection: $settings.llmProvider) {
                        ForEach(providerChoices, id: \.self) { id in
                            Text(label(for: id)).tag(id)
                        }
                    }
                    .labelsHidden()
                    .pickerStyle(.menu)
                    .frame(maxWidth: .infinity, alignment: .leading)

                    Divider().overlay(Theme.hairline)

                    step(2, "Conecte com sua API key")
                    keyStep

                    statusBanner

                    if connection == .connected {
                        Divider().overlay(Theme.hairline)
                        step(3, "Escolha o modelo")
                        modelStep
                    }
                }

                sectionCard(title: "Ajuda") {
                    Text("Percorre as 7 abas outra vez para lembrar o que cada uma faz.")
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.muted)
                    primaryButton("VER TOUR DE NOVO", disabled: onRestartTabTour == nil) {
                        onRestartTabTour?()
                    }
                }
            }
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(Theme.gutter)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .task { await providerChanged() }
        .onChange(of: settings.llmProvider) { _, _ in
            Task { await providerChanged() }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            DotMatrixText(text: "AJUSTES", dot: 2.6, gap: 1.1, lit: Theme.accent)
            Text("Pasta de estudos e IA que gera e corrige as perguntas.")
                .font(Theme.bodyFont)
                .foregroundStyle(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: - Passo 2: key

    @ViewBuilder
    private var keyStep: some View {
        if keychainHasKey && !editingKey {
            HStack(spacing: 10) {
                Image(systemName: "key.fill")
                    .foregroundStyle(Theme.accent)
                Text("Key do \(label(for: settings.llmProvider)) salva")
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.textPrimary)
                Spacer(minLength: 8)
                secondaryButton("TROCAR", disabled: connection == .connecting) {
                    editingKey = true
                    draftKey = ""
                }
                secondaryButton("REMOVER", disabled: connection == .connecting) {
                    removeKey()
                }
            }
        } else {
            HStack(spacing: 10) {
                SecureField("Cole a API key aqui", text: $draftKey)
                    .textFieldStyle(.plain)
                    .font(Theme.bodyFont)
                    .padding(10)
                    .background(fieldBackground)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .stroke(Theme.hairline, lineWidth: 1)
                    )
                    .onSubmit { Task { await connectWithDraft() } }

                primaryButton(
                    connection == .connecting ? "…" : "CONECTAR",
                    disabled: connection == .connecting || trimmedDraft.isEmpty
                ) {
                    Task { await connectWithDraft() }
                }
            }

            HStack(spacing: 12) {
                if let url = keysURL(for: settings.llmProvider) {
                    Link("Onde pego minha key do \(label(for: settings.llmProvider))?", destination: url)
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.accentSoft)
                }
                if keychainHasKey {
                    Button("Cancelar") {
                        editingKey = false
                        draftKey = ""
                    }
                    .buttonStyle(.plain)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                }
            }
        }
    }

    @ViewBuilder
    private var statusBanner: some View {
        switch connection {
        case .idle:
            EmptyView()
        case .connecting:
            banner(color: Theme.accent) {
                ProgressView().controlSize(.small)
                Text("Conectando ao \(label(for: settings.llmProvider))…")
            }
        case .connected:
            banner(color: Self.successInk) {
                Image(systemName: "checkmark.circle.fill")
                Text("Conectado ao \(label(for: settings.llmProvider)) · \(models.count) modelos disponíveis")
            }
        case .failed(let reason):
            banner(color: Self.errorInk) {
                Image(systemName: "exclamationmark.triangle.fill")
                Text(reason)
            }
        }
    }

    private func banner<Content: View>(color: Color, @ViewBuilder content: () -> Content) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            content()
        }
        .font(Theme.metaFont)
        .foregroundStyle(color)
        .fixedSize(horizontal: false, vertical: true)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.10))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(color.opacity(0.35), lineWidth: 1)
        )
    }

    // MARK: - Passo 3: modelo

    private var modelStep: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Text("Em uso:")
                    .foregroundStyle(Theme.muted)
                Text(settings.llmModel(for: settings.llmProvider) ?? "padrão do \(label(for: settings.llmProvider))")
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                if applyingModel {
                    ProgressView().controlSize(.small)
                }
            }
            .font(Theme.metaFont)

            TextField("Buscar modelo (ex.: gpt, claude, llama)", text: $modelSearch)
                .textFieldStyle(.plain)
                .font(Theme.bodyFont)
                .padding(10)
                .background(fieldBackground)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .stroke(Theme.hairline, lineWidth: 1)
                )

            ScrollView {
                LazyVStack(spacing: 4) {
                    if filteredModels.isEmpty {
                        Text("Nenhum modelo com esse nome")
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                    }
                    ForEach(filteredModels) { model in
                        modelRow(model)
                    }
                }
            }
            .frame(height: 260)
            .background(Color.white.opacity(0.03))
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))

            if let modelMessage {
                Text(modelMessage)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func modelRow(_ model: APILLMModel) -> some View {
        let selected = settings.llmModel(for: settings.llmProvider) == model.id
        return Button {
            Task { await selectModel(model.id) }
        } label: {
            HStack(spacing: 10) {
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(selected ? Theme.accent : Theme.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(model.name)
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                    if model.name != model.id {
                        Text(model.id)
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.muted)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(selected ? Theme.accent.opacity(0.14) : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(applyingModel)
    }

    private var filteredModels: [APILLMModel] {
        let query = modelSearch.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !query.isEmpty else { return models }
        return models.filter {
            $0.id.lowercased().contains(query) || $0.name.lowercased().contains(query)
        }
    }

    // MARK: - Ações

    private var trimmedDraft: String {
        draftKey.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Ao abrir a tela ou trocar de provider: reconecta com a key salva, se houver.
    private func providerChanged() async {
        editingKey = false
        draftKey = ""
        models = []
        modelSearch = ""
        modelMessage = nil
        keychainHasKey = KeychainStore.hasLLMKey(provider: settings.llmProvider)

        guard keychainHasKey,
              let saved = try? KeychainStore.loadLLMKey(provider: settings.llmProvider) else {
            connection = .idle
            return
        }
        await connect(key: saved, saveOnSuccess: false)
    }

    private func connectWithDraft() async {
        let key = trimmedDraft
        guard !key.isEmpty else { return }
        await connect(key: key, saveOnSuccess: true)
    }

    private func connect(key: String, saveOnSuccess: Bool) async {
        let provider = settings.llmProvider
        connection = .connecting
        modelMessage = nil
        do {
            let result = try await api.connectLLM(provider: provider, apiKey: key)
            // Usuário trocou de provider no meio do caminho.
            guard provider == settings.llmProvider else { return }

            guard result.ok else {
                connection = .failed(result.reason ?? "Não foi possível conectar.")
                return
            }

            if saveOnSuccess {
                do {
                    try KeychainStore.saveLLMKey(provider: provider, key: key)
                } catch {
                    connection = .failed("Conectou, mas não consegui salvar a key no Mac: \(error.localizedDescription)")
                    return
                }
                keychainHasKey = true
                editingKey = false
                draftKey = ""
            }

            models = result.models
            connection = .connected
            // Reaplica o modelo salvo (a API guarda em memória).
            _ = try? await api.setLLMModel(provider: provider, model: settings.llmModel(for: provider))
        } catch {
            guard provider == settings.llmProvider else { return }
            connection = .failed(serverReason(error))
        }
    }

    private func selectModel(_ id: String) async {
        let provider = settings.llmProvider
        applyingModel = true
        defer { applyingModel = false }
        do {
            _ = try await api.setLLMModel(provider: provider, model: id)
            settings.llmModels[provider] = id
            modelMessage = nil
        } catch {
            modelMessage = "Não troquei o modelo: \(serverReason(error))"
        }
    }

    private func removeKey() {
        let provider = settings.llmProvider
        try? KeychainStore.deleteLLMKey(provider: provider)
        keychainHasKey = false
        editingKey = false
        models = []
        connection = .idle
        Task { _ = try? await api.clearLLMKey(provider: provider) }
    }

    /// Erros do servidor do ReCall (não do provider) em linguagem simples.
    private func serverReason(_ error: Error) -> String {
        if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet, .networkConnectionLost:
                return "Sem internet. Conecte-se e tente de novo."
            case .timedOut:
                return "O servidor do ReCall demorou demais para responder."
            default:
                return "Não consegui falar com o servidor do ReCall."
            }
        }
        if case EstudosAPIError.http(let code, _) = error {
            if code == 404 {
                return "O servidor do ReCall está desatualizado e ainda não tem esta função."
            }
            return "O servidor do ReCall respondeu com erro (HTTP \(code))."
        }
        return error.localizedDescription
    }

    private func pickStudyFolder() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Usar esta pasta"
        panel.message = "Escolha a pasta Estudos (com as pastas por dia DD-MM-YY ou DD-MM-YYYY)"
        if !settings.vaultPath.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: settings.vaultPath)
        }
        if panel.runModal() == .OK, let url = panel.url {
            settings.vaultPath = url.path
        }
    }

    // MARK: - Componentes

    private func step(_ number: Int, _ title: String) -> some View {
        HStack(spacing: 8) {
            Text("\(number)")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.bg)
                .frame(width: 18, height: 18)
                .background(Circle().fill(Theme.accent))
            Text(title)
                .font(Theme.navFont)
                .foregroundStyle(Theme.textPrimary)
        }
    }

    private func sectionCard<Content: View>(
        title: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title.uppercased())
                .font(Theme.metaFont)
                .foregroundStyle(Theme.accent)
            content()
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .liquidGlassCard(cornerRadius: 18)
    }

    private var fieldBackground: some View {
        Color.white.opacity(0.06)
    }

    private func primaryButton(
        _ title: String,
        disabled: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Text(title)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.bg)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Theme.accent)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1)
    }

    private func secondaryButton(
        _ title: String,
        disabled: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Text(title)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.accent)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color.white.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .stroke(Theme.hairline, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1)
    }

    private func label(for id: String) -> String {
        switch id {
        case "openrouter": "OpenRouter"
        case "openai": "OpenAI"
        case "anthropic": "Anthropic"
        case "google": "Google Gemini"
        case "groq": "Groq"
        case "deepseek": "DeepSeek"
        case "mistral": "Mistral"
        case "opencode": "OpenCode Zen"
        default: id
        }
    }

    private func keysURL(for id: String) -> URL? {
        let raw: String? = switch id {
        case "openrouter": "https://openrouter.ai/keys"
        case "openai": "https://platform.openai.com/api-keys"
        case "anthropic": "https://console.anthropic.com/settings/keys"
        case "google": "https://aistudio.google.com/apikey"
        case "groq": "https://console.groq.com/keys"
        case "deepseek": "https://platform.deepseek.com/api_keys"
        case "mistral": "https://console.mistral.ai/api-keys"
        case "opencode": "https://opencode.ai/zen"
        default: nil
        }
        return raw.flatMap(URL.init(string:))
    }
}

import AppKit
import SwiftUI

struct VaultView: View {
    @Bindable var settings: AppSettings
    @State private var status: APIVaultStatus?
    @State private var days: [APIVaultDay] = []
    @State private var rootFiles: [APIVaultFile] = []
    @State private var dayFiles: [APIVaultFile] = []
    @State private var selectedDay: String?
    @State private var selectedNote: APIVaultNote?
    @State private var message: String?
    @State private var isBusy = false

    private let api = EstudosAPIClient()

    var body: some View {
        HStack(alignment: .top, spacing: Theme.gutter) {
            GlassPanel {
                VStack(alignment: .leading, spacing: 14) {
                    DotMatrixText(text: "ESTUDOS", dot: 2.6, gap: 1.1, lit: Theme.accent)

                    Text("Pasta local de notas .md — cada usuario aponta a sua.")
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.muted)

                    pathControls

                    if let status {
                        statusBlock(status)
                    }

                    if let message {
                        Text(message)
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.muted)
                            .lineLimit(3)
                    }

                    HStack(spacing: 8) {
                        Button {
                            Task { await refreshAll() }
                        } label: {
                            Text(isBusy ? "…" : "ATUALIZAR")
                                .font(Theme.metaFont)
                                .foregroundStyle(Theme.bg)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(Theme.accent)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(isBusy)

                        Button {
                            pickFolder()
                        } label: {
                            Text("ESCOLHER PASTA")
                                .font(Theme.metaFont)
                                .foregroundStyle(Theme.accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(Color.white.opacity(0.06))
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }

                    if let selectedDay {
                        Button {
                            Task { await generatePack(for: selectedDay) }
                        } label: {
                            Text(isBusy ? "GERANDO…" : "GERAR PACOTE 3+2")
                                .font(Theme.metaFont)
                                .foregroundStyle(Theme.bg)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .frame(maxWidth: .infinity)
                                .background(Theme.accentSoft)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(isBusy)
                        Text("Lê os .md de \(selectedDay) no Mac e envia pra API.")
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.muted)
                    }

                    dayList
                    Spacer(minLength: 0)
                }
            }
            .frame(width: 320)

            GlassPanel {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        DotMatrixText(
                            text: selectedNote == nil ? "NOTAS" : "LEITURA",
                            dot: 2.4,
                            gap: 1.0,
                            lit: Theme.accent
                        )
                        Spacer()
                        if selectedNote != nil {
                            Button("Voltar a lista") {
                                selectedNote = nil
                            }
                            .buttonStyle(.plain)
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.accent)
                        }
                    }

                    if let selectedNote {
                        noteReader(selectedNote)
                    } else {
                        filesList
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .padding(Theme.gutter)
        .task { await bootstrap() }
    }

    private var pathControls: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Pasta de notas")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.accent)
            TextField("/caminho/para/Estudos", text: $settings.vaultPath)
                .textFieldStyle(.plain)
                .font(Theme.bodyFont)
                .padding(10)
                .background(Color.white.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .stroke(Theme.hairline, lineWidth: 1)
                )
        }
    }

    private func statusBlock(_ status: APIVaultStatus) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(status.readable ? "Conectado" : "Desconectado")
                .font(Theme.metaFont)
                .foregroundStyle(status.readable ? Theme.mint : Theme.accentSoft)
            Text("\(status.dayFolderCount) dias · \(status.rootMarkdownCount) .md na raiz")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.muted)
            if let error = status.error {
                Text(error)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
            }
        }
    }

    private var dayList: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Pastas do dia")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.accent)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    Button {
                        selectedDay = nil
                        selectedNote = nil
                        Task { await loadRootFiles() }
                    } label: {
                        dayRow(title: "Raiz", count: rootFiles.count, selected: selectedDay == nil)
                    }
                    .buttonStyle(.plain)

                    ForEach(days) { day in
                        Button {
                            selectedDay = day.folder
                            selectedNote = nil
                            Task { await loadDayFiles(day.folder) }
                        } label: {
                            dayRow(
                                title: day.folder,
                                count: day.markdownCount,
                                selected: selectedDay == day.folder
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func dayRow(title: String, count: Int, selected: Bool) -> some View {
        HStack {
            Text(title)
                .font(Theme.bodyFont)
                .foregroundStyle(selected ? Theme.bg : Theme.text)
            Spacer()
            Text("\(count)")
                .font(Theme.metaFont)
                .foregroundStyle(selected ? Theme.bg.opacity(0.7) : Theme.muted)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(selected ? Theme.accent : Color.white.opacity(0.04))
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }

    private var filesList: some View {
        let files = selectedDay == nil ? rootFiles : dayFiles
        return Group {
            if files.isEmpty {
                Text(isBusy ? "Carregando…" : "Nenhum .md neste nivel.")
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.muted)
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        ForEach(files) { file in
                            Button {
                                Task { await openNote(file.relativePath) }
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(file.name)
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(Theme.text)
                                    Text(file.preview.isEmpty ? "—" : file.preview)
                                        .font(Theme.metaFont)
                                        .foregroundStyle(Theme.muted)
                                        .lineLimit(2)
                                }
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.white.opacity(0.05))
                                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                                        .stroke(Theme.hairline, lineWidth: 1)
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private var vaultRootURL: URL? {
        let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
        return path.isEmpty ? nil : URL(fileURLWithPath: (path as NSString).expandingTildeInPath, isDirectory: true)
    }

    private func noteReader(_ note: APIVaultNote) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(note.name)
                .font(Theme.panelTitle)
                .foregroundStyle(Theme.text)
            Text(note.relativePath)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.muted)
            ScrollView {
                MarkdownNoteContent(
                    markdown: note.content,
                    vaultRoot: vaultRootURL,
                    noteDirectory: vaultRootURL?
                        .appendingPathComponent(note.relativePath)
                        .deletingLastPathComponent()
                )
            }
        }
    }

    private func pickFolder() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Usar esta pasta"
        panel.message = "Escolha a pasta de notas (pasta com dias DD-MM-YY ou DD-MM-YYYY)"
        if panel.runModal() == .OK, let url = panel.url {
            settings.vaultPath = url.path
            Task { await applyPathAndRefresh() }
        }
    }

    private func bootstrap() async {
        if settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false {
            await applyPathAndRefresh()
        } else {
            await refreshAll()
        }
    }

    private func applyPathAndRefresh() async {
        let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !path.isEmpty else {
            message = "Informe o caminho da pasta Estudos."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            try refreshLocalVault(root: path)
            message = "Notas prontas."
        } catch {
            message = error.localizedDescription
        }
    }

    private func refreshAll() async {
        isBusy = true
        defer { isBusy = false }
        do {
            let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !path.isEmpty else {
                status = nil
                days = []
                rootFiles = []
                dayFiles = []
                message = "Defina a pasta ESTUDOS no Mac."
                return
            }
            try refreshLocalVault(root: path)
            message = "OK · notas no Mac"
        } catch {
            message = error.localizedDescription
        }
    }

    private func refreshLocalVault(root: String) throws {
        let dayNames = try LocalVaultReader.listDays(root: root)
        days = try dayNames.map { folder in
            let count = try LocalVaultReader.listMarkdownFiles(root: root, dayFolder: folder).count
            return APIVaultDay(folder: folder, markdownCount: count)
        }
        rootFiles = try listRootMarkdown(root: root)
        status = APIVaultStatus(
            configured: true,
            rootPath: root,
            exists: true,
            readable: true,
            dayFolderCount: days.count,
            rootMarkdownCount: rootFiles.count,
            error: nil
        )
        if let selectedDay {
            dayFiles = try mapDayFiles(root: root, day: selectedDay)
        }
    }

    private func listRootMarkdown(root: String) throws -> [APIVaultFile] {
        let url = URL(fileURLWithPath: (root as NSString).expandingTildeInPath, isDirectory: true)
        let files = try FileManager.default.contentsOfDirectory(
            at: url,
            includingPropertiesForKeys: [.fileSizeKey, .contentModificationDateKey],
            options: [.skipsHiddenFiles]
        )
        return try files
            .filter { $0.pathExtension.lowercased() == "md" }
            .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
            .map { try mapFile($0, relativePath: $0.lastPathComponent) }
    }

    private func mapDayFiles(root: String, day: String) throws -> [APIVaultFile] {
        try LocalVaultReader.listMarkdownFiles(root: root, dayFolder: day).map { url in
            try mapFile(url, relativePath: "\(day)/\(url.lastPathComponent)")
        }
    }

    private func mapFile(_ url: URL, relativePath: String) throws -> APIVaultFile {
        let values = try url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let content = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
        let preview = String(content.prefix(120))
            .replacingOccurrences(of: "\n", with: " ")
        return APIVaultFile(
            name: url.lastPathComponent,
            relativePath: relativePath,
            sizeBytes: values.fileSize ?? content.utf8.count,
            modifiedAt: values.contentModificationDate,
            preview: preview
        )
    }

    private func loadDaysAndRoot() async {
        do {
            let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !path.isEmpty else { return }
            try refreshLocalVault(root: path)
        } catch {
            days = []
            rootFiles = []
            message = error.localizedDescription
        }
    }

    private func loadRootFiles() async {
        do {
            let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            rootFiles = try listRootMarkdown(root: path)
        } catch {
            rootFiles = []
            message = error.localizedDescription
        }
    }

    private func loadDayFiles(_ day: String) async {
        do {
            let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            dayFiles = try mapDayFiles(root: path, day: day)
        } catch {
            dayFiles = []
            message = error.localizedDescription
        }
    }

    private func openNote(_ relativePath: String) async {
        do {
            let path = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            let url = URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
                .appendingPathComponent(relativePath)
            let content = try String(contentsOf: url, encoding: .utf8)
            let day = relativePath.split(separator: "/").first.map(String.init)
            selectedNote = APIVaultNote(
                name: url.lastPathComponent,
                relativePath: relativePath,
                dayFolder: day.flatMap { LocalVaultReader.isDayFolder($0) ? $0 : nil },
                content: content,
                sizeBytes: content.utf8.count
            )
        } catch {
            message = error.localizedDescription
        }
    }

    private func generatePack(for dayFolder: String) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let root = settings.vaultPath.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !root.isEmpty else { throw LocalVaultError.vaultPathMissing }
            settings.lastVaultDayFolder = dayFolder
            let pack = try await api.generatePackFromLocalDay(root: root, dayFolder: dayFolder)
            let level = pack.difficulty.map { "N\($0)/5 · " } ?? ""
            message = "Pacote \(level)\(pack.cards.count) cards · \(pack.provider)/\(pack.model) · \(dayFolder)"
        } catch {
            message = error.localizedDescription
        }
    }
}

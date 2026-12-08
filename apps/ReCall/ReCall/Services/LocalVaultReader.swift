import Foundation

/// Lê o vault ESTUDOS no disco do Mac (a API na VPS não vê esses paths).
enum LocalVaultReader {
    private static let dayFolderRegex = try! NSRegularExpression(
        pattern: #"^\d{2}-\d{2}-\d{2}(\d{2})?$"#
    )

    struct DayMarkdown {
        var dayFolder: String
        var title: String
        var body: String
        var fileCount: Int
    }

    static func isDayFolder(_ name: String) -> Bool {
        let range = NSRange(name.startIndex..<name.endIndex, in: name)
        return dayFolderRegex.firstMatch(in: name, range: range) != nil
    }

    static func listDays(root: String) throws -> [String] {
        let url = URL(fileURLWithPath: expandHome(root), isDirectory: true)
        let contents = try FileManager.default.contentsOfDirectory(
            at: url,
            includingPropertiesForKeys: [.isDirectoryKey],
            options: [.skipsHiddenFiles]
        )
        return contents
            .filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
            .map(\.lastPathComponent)
            .filter(isDayFolder)
            .sorted()
    }

    static func listMarkdownFiles(root: String, dayFolder: String) throws -> [URL] {
        guard isDayFolder(dayFolder) else {
            throw LocalVaultError.invalidDayFolder(dayFolder)
        }
        let dayURL = URL(fileURLWithPath: expandHome(root), isDirectory: true)
            .appendingPathComponent(dayFolder, isDirectory: true)
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: dayURL.path, isDirectory: &isDir), isDir.boolValue else {
            throw LocalVaultError.dayNotFound(dayFolder)
        }
        let files = try FileManager.default.contentsOfDirectory(
            at: dayURL,
            includingPropertiesForKeys: nil,
            options: [.skipsHiddenFiles]
        )
        return files
            .filter { $0.pathExtension.lowercased() == "md" }
            .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
    }

    /// Concatena todos os `.md` do dia (separador `---` + título por ficheiro).
    static func concatDayMarkdown(root: String, dayFolder: String) throws -> DayMarkdown {
        let files = try listMarkdownFiles(root: root, dayFolder: dayFolder)
        guard !files.isEmpty else {
            throw LocalVaultError.dayHasNoMarkdown(dayFolder)
        }
        let parts: [String] = try files.map { url in
            let content = try String(contentsOf: url, encoding: .utf8)
            return "# \(url.lastPathComponent)\n\n\(content.trimmingCharacters(in: .whitespacesAndNewlines))"
        }
        return DayMarkdown(
            dayFolder: dayFolder,
            title: "Notas \(dayFolder)",
            body: parts.joined(separator: "\n\n---\n\n"),
            fileCount: files.count
        )
    }

    private static func expandHome(_ input: String) -> String {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("~/") {
            return (trimmed as NSString).expandingTildeInPath
        }
        return trimmed
    }
}

enum LocalVaultError: LocalizedError {
    case invalidDayFolder(String)
    case dayNotFound(String)
    case dayHasNoMarkdown(String)
    case vaultPathMissing

    var errorDescription: String? {
        switch self {
        case .invalidDayFolder(let day):
            return "Pasta do dia invalida: \(day)"
        case .dayNotFound(let day):
            return "Pasta do dia nao encontrada: \(day)"
        case .dayHasNoMarkdown(let day):
            return "Nenhum .md em \(day)"
        case .vaultPathMissing:
            return "Defina a pasta ESTUDOS em Notas / Ajustes"
        }
    }
}

import SwiftUI

/// Blocos de uma nota: texto + embeds de imagem (Obsidian / markdown).
enum NoteContentBlock: Identifiable, Equatable {
    case text(String)
    case image(name: String)

    var id: String {
        switch self {
        case .text(let value):
            "text-\(value.hashValue)"
        case .image(let name):
            "image-\(name)"
        }
    }
}

enum NoteContentParser {
    /// Suporta `![[file.png]]` (Obsidian) e `![alt](file.png)`.
    static func parse(_ markdown: String) -> [NoteContentBlock] {
        let pattern =
            #"!\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]|!\[([^\]]*)\]\(([^)]+)\)"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else {
            return [.text(markdown)]
        }

        let ns = markdown as NSString
        let full = NSRange(location: 0, length: ns.length)
        let matches = regex.matches(in: markdown, range: full)

        var blocks: [NoteContentBlock] = []
        var cursor = 0

        for match in matches {
            if match.range.location > cursor {
                let slice = ns.substring(
                    with: NSRange(location: cursor, length: match.range.location - cursor)
                )
                appendText(slice, to: &blocks)
            }

            if match.range(at: 1).location != NSNotFound {
                let raw = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces)
                let name = (raw as NSString).lastPathComponent
                blocks.append(.image(name: name))
            } else if match.range(at: 3).location != NSNotFound {
                let raw = ns.substring(with: match.range(at: 3)).trimmingCharacters(in: .whitespaces)
                // URL web fica inteira; caminho local vira só o nome do arquivo.
                let isWeb = raw.lowercased().hasPrefix("http://") || raw.lowercased().hasPrefix("https://")
                let name = isWeb ? raw : ((raw.removingPercentEncoding ?? raw) as NSString).lastPathComponent
                blocks.append(.image(name: name))
            }

            cursor = match.range.location + match.range.length
        }

        if cursor < ns.length {
            appendText(ns.substring(from: cursor), to: &blocks)
        }

        return blocks.isEmpty ? [.text(markdown)] : blocks
    }

    private static func appendText(_ raw: String, to blocks: inout [NoteContentBlock]) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        blocks.append(.text(raw))
    }
}

struct MarkdownNoteContent: View {
    let markdown: String
    /// Raiz da pasta de notas no Mac.
    let vaultRoot: URL?
    /// Pasta onde a nota está (imagens relativas ficam aqui).
    let noteDirectory: URL?

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 14) {
            ForEach(NoteContentParser.parse(markdown)) { block in
                switch block {
                case .text(let text):
                    Text(text)
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.text)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                case .image(let name):
                    NoteImage(name: name, vaultRoot: vaultRoot, noteDirectory: noteDirectory)
                }
            }
        }
    }
}

/// Acha o arquivo de imagem dentro da pasta de notas (estilo Obsidian).
enum NoteImageResolver {
    private static let maxScannedFiles = 20_000

    static func resolve(name: String, vaultRoot: URL?, noteDirectory: URL?) -> URL? {
        let fm = FileManager.default
        let candidates = [noteDirectory, noteDirectory?.appendingPathComponent("attachments"),
                          vaultRoot, vaultRoot?.appendingPathComponent("attachments")]
            .compactMap { $0?.appendingPathComponent(name) }
        if let hit = candidates.first(where: { fm.fileExists(atPath: $0.path) }) {
            return hit
        }
        guard let root = vaultRoot,
              let walker = fm.enumerator(
                at: root,
                includingPropertiesForKeys: nil,
                options: [.skipsHiddenFiles, .skipsPackageDescendants]
              )
        else { return nil }
        var scanned = 0
        for case let url as URL in walker {
            scanned += 1
            if scanned > maxScannedFiles { break }
            if url.lastPathComponent == name { return url }
        }
        return nil
    }
}

private struct NoteImage: View {
    let name: String
    let vaultRoot: URL?
    let noteDirectory: URL?

    @State private var image: NSImage?
    @State private var failed = false

    private var webURL: URL? {
        let lower = name.lowercased()
        guard lower.hasPrefix("http://") || lower.hasPrefix("https://") else { return nil }
        return URL(string: name)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let webURL {
                AsyncImage(url: webURL) { phase in
                    switch phase {
                    case .success(let image):
                        framed(image.resizable())
                    case .failure:
                        failure
                    default:
                        ProgressView().frame(maxWidth: .infinity, minHeight: 120)
                    }
                }
            } else if let image {
                framed(Image(nsImage: image).resizable())
            } else if failed {
                failure
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 120)
            }

            Text(webURL == nil ? name : (webURL?.lastPathComponent ?? name))
                .font(Theme.metaFont)
                .foregroundStyle(Theme.muted)
        }
        .task(id: name) { await loadLocal() }
    }

    private func framed(_ image: Image) -> some View {
        image
            .scaledToFit()
            .frame(maxWidth: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(Theme.hairline, lineWidth: 1)
            )
    }

    private var failure: some View {
        Text("Imagem não encontrada na pasta de notas: \(name)")
            .font(Theme.metaFont)
            .foregroundStyle(Theme.muted)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.white.opacity(0.04))
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    private func loadLocal() async {
        guard webURL == nil else { return }
        let name = name, root = vaultRoot, dir = noteDirectory
        let loaded: NSImage? = await Task.detached(priority: .userInitiated) {
            guard let url = NoteImageResolver.resolve(name: name, vaultRoot: root, noteDirectory: dir) else {
                return nil
            }
            return NSImage(contentsOf: url)
        }.value
        image = loaded
        failed = loaded == nil
    }
}

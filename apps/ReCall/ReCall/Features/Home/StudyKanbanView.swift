import SwiftUI

struct StudyKanbanView: View {
    @Bindable var viewModel: HomeViewModel

    @State private var composingColumn: StudyColumn?
    @State private var newTitle = ""
    @State private var newDetail = ""
    @FocusState private var newTitleFocused: Bool

    var body: some View {
        GlassPanel {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    DotMatrixText(text: "KANBAN", dot: 2.6, gap: 1.1, lit: Theme.accent)
                    Spacer(minLength: 8)
                    Text("＋ Nova tarefa")
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                }

                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        ForEach(StudyColumn.allCases) { column in
                            columnBlock(column)
                        }
                    }
                }
            }
        }
    }

    private func columnBlock(_ column: StudyColumn) -> some View {
        let items = viewModel.items(in: column)
        let isComposing = composingColumn == column
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(column.rawValue.uppercased())
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.accent)
                Spacer()
                Text("\(items.count)")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                Button {
                    beginCompose(in: column)
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(Theme.accent)
                        .frame(width: 22, height: 22)
                        .background(Color.white.opacity(0.08))
                        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                }
                .buttonStyle(.plain)
                .help("Nova tarefa nesta coluna")
            }

            if isComposing {
                composeForm(for: column)
            }

            if items.isEmpty && !isComposing {
                Text("Nada aqui")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
            } else {
                ForEach(items) { item in
                    card(item)
                }
            }
        }
        .padding(10)
        .background(Theme.bg.opacity(0.35))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func card(_ item: StudyItem) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .lineLimit(2)
            Text(item.detail)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.muted)
                .lineLimit(2)
            Menu {
                ForEach(StudyColumn.allCases) { column in
                    if column != item.column {
                        Button(column.rawValue) {
                            viewModel.move(item, to: column)
                        }
                    }
                }
            } label: {
                Text("MOVER")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.accent)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white.opacity(0.05))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(Theme.hairline, lineWidth: 1)
        )
    }

    private func composeForm(for column: StudyColumn) -> some View {
        let canSave = !newTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VStack(alignment: .leading, spacing: 6) {
            TextField("Título da tarefa", text: $newTitle)
                .textFieldStyle(.plain)
                .font(Theme.navFont)
                .foregroundStyle(Theme.textPrimary)
                .padding(8)
                .background(Color.white.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .focused($newTitleFocused)
                .onSubmit { saveCompose(to: column) }

            TextField("Detalhe (opcional)", text: $newDetail)
                .textFieldStyle(.plain)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.muted)
                .padding(8)
                .background(Color.white.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .onSubmit { saveCompose(to: column) }

            HStack(spacing: 10) {
                Button("Adicionar") { saveCompose(to: column) }
                    .buttonStyle(.plain)
                    .font(Theme.metaFont)
                    .foregroundStyle(canSave ? Theme.accent : Theme.muted)
                    .disabled(!canSave)
                Button("Cancelar") { cancelCompose() }
                    .buttonStyle(.plain)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
            }
        }
        .padding(8)
        .background(Theme.accent.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(Theme.accent.opacity(0.35), lineWidth: 1)
        )
    }

    private func beginCompose(in column: StudyColumn) {
        composingColumn = column
        newTitle = ""
        newDetail = ""
        DispatchQueue.main.async {
            newTitleFocused = true
        }
    }

    private func cancelCompose() {
        composingColumn = nil
        newTitle = ""
        newDetail = ""
        newTitleFocused = false
    }

    private func saveCompose(to column: StudyColumn) {
        guard viewModel.addStudyItem(
            title: newTitle,
            detail: newDetail,
            column: column
        ) != nil else { return }
        cancelCompose()
    }
}

import SwiftUI

struct ReviewSessionView: View {
    @Bindable var viewModel: CardsViewModel
    @FocusState private var answerFocused: Bool

    var body: some View {
        VStack(spacing: Theme.gutter) {
            header

            if viewModel.isSessionFinished {
                finishedPanel
            } else if let card = viewModel.currentCard {
                activePanel(card)
            } else {
                GlassPanel {
                    Text("Nenhum card na fila.")
                        .font(Theme.bodyFont)
                        .foregroundStyle(Theme.slate)
                }
            }
        }
    }

    private var header: some View {
        HStack {
            Button {
                viewModel.exitSession()
            } label: {
                Label("Biblioteca", systemImage: "chevron.left")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.peach)
            }
            .buttonStyle(.plain)

            Spacer()

            DotMatrixText(text: "SESSAO", dot: 2.4, gap: 1.0, lit: Theme.peach)

            Spacer()

            DotMatrixText(
                text: viewModel.sessionProgressLabel,
                dot: 2.2,
                gap: 1.0,
                lit: Theme.ember
            )
        }
    }

    private func activePanel(_ card: FlashCard) -> some View {
        GlassPanel {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 10) {
                    kindBadge(card.kind)
                    Text(card.sourcePath)
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.slate)
                        .lineLimit(1)
                }

                Text(card.question)
                    .font(.system(size: 28, weight: .semibold, design: .default))
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)

                if viewModel.showingFeedback, let result = viewModel.lastResult {
                    feedbackBlock(result, card: card)
                } else if card.kind == .closed {
                    closedPrompt(card)
                } else {
                    openPrompt
                }

                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear {
            if card.kind == .open {
                answerFocused = true
            }
        }
        .onChange(of: viewModel.sessionIndex) { _, _ in
            if viewModel.currentCard?.kind == .open {
                answerFocused = true
            }
        }
    }

    private var openPrompt: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Pergunta aberta — escreva com suas palavras")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.slate)

            TextEditor(text: $viewModel.draftAnswer)
                .font(Theme.bodyFont)
                .foregroundStyle(Theme.textPrimary)
                .scrollContentBackground(.hidden)
                .padding(12)
                .frame(minHeight: 140, maxHeight: 220)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color.white.opacity(0.06))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(Theme.hairline, lineWidth: 1)
                )
                .focused($answerFocused)

            submitButton(disabled: viewModel.isSubmitting || viewModel.draftAnswer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    private func closedPrompt(_ card: FlashCard) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Pergunta fechada — escolha uma alternativa")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.slate)

            ForEach(Array(card.options.enumerated()), id: \.offset) { index, option in
                let selected = viewModel.selectedOption == option
                Button {
                    viewModel.selectOption(option)
                } label: {
                    HStack(alignment: .top, spacing: 12) {
                        Text(optionLetter(index))
                            .font(Theme.metaFont)
                            .foregroundStyle(selected ? Theme.midnight : Theme.peach)
                            .frame(width: 22, height: 22)
                            .background(
                                Circle().fill(selected ? Theme.peach : Color.white.opacity(0.08))
                            )
                        Text(option)
                            .font(Theme.bodyFont)
                            .foregroundStyle(selected ? Theme.midnight : Theme.textPrimary)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(selected ? Theme.peach.opacity(0.92) : Color.white.opacity(0.05))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(selected ? Theme.peach : Theme.hairline, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }

            submitButton(disabled: viewModel.isSubmitting || viewModel.selectedOption == nil)
        }
    }

    private func submitButton(disabled: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
        Button {
            viewModel.submitAnswer()
        } label: {
            DotMatrixText(
                text: viewModel.isSubmitting ? "..." : "ENVIAR",
                dot: 2.2,
                gap: 1.0,
                lit: Theme.midnight,
                dim: Color.white.opacity(0.14)
            )
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity)
            .background(Theme.peach)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1)

            if let error = viewModel.submitError {
                Text(error)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Color(red: 1.0, green: 0.45, blue: 0.45))
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func feedbackBlock(_ result: GradeResult, card: FlashCard) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                DotMatrixText(text: result.grade.rawValue, dot: 2.4, gap: 1.0, lit: gradeColor(result.grade))
                Spacer()
                Text("proximo em \(card.intervalDays)d")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.slate)
            }

            Text(result.feedback)
                .font(Theme.bodyFont)
                .foregroundStyle(Theme.textPrimary)

            VStack(alignment: .leading, spacing: 6) {
                Text("Gabarito")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.slate)
                Text(card.referenceAnswer)
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.peach)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color.white.opacity(0.05))
            )

            Button {
                viewModel.advanceAfterFeedback()
            } label: {
                DotMatrixText(
                    text: "PROXIMO",
                    dot: 2.2,
                    gap: 1.0,
                    lit: Theme.midnight,
                    dim: Color.white.opacity(0.14)
                )
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity)
                .background(Theme.peach)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
        }
    }

    private var finishedPanel: some View {
        GlassPanel {
            VStack(spacing: 18) {
                DotMatrixText(text: "FIM", dot: 3.2, gap: 1.2, lit: Theme.peach)
                Text("Pacote concluido: \(LLMQuestionPack.openCount) abertas + \(LLMQuestionPack.closedCount) fechadas.")
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.slate)
                Text("Voce revisou \(viewModel.sessionCompletedCount) cards nesta sessao.")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.slate)
                Button {
                    viewModel.exitSession()
                } label: {
                    Text("Voltar a biblioteca")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Theme.midnight)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(Theme.peach)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func kindBadge(_ kind: QuestionKind) -> some View {
        Text(kind.rawValue)
            .font(Theme.metaFont)
            .foregroundStyle(kind == .open ? Theme.midnight : Theme.peach)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(kind == .open ? Theme.peach : Color.white.opacity(0.08))
            .clipShape(Capsule())
    }

    private func optionLetter(_ index: Int) -> String {
        let letters = ["A", "B", "C", "D", "E", "F"]
        return index < letters.count ? letters[index] : "\(index + 1)"
    }

    private func gradeColor(_ grade: ReviewGrade) -> Color {
        switch grade {
        case .again: return Theme.ember
        case .hard: return Theme.peach.opacity(0.85)
        case .good, .easy: return Theme.peach
        }
    }
}
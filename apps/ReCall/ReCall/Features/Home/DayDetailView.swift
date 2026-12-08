import SwiftUI

struct DayDetailView: View {
    let day: CalendarDay
    let log: DayLog?
    let completedGoals: [StudyGoal]
    var isLoading: Bool = false
    var onClose: () -> Void

    private var title: String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pt_BR")
        formatter.dateFormat = "d 'de' MMMM"
        return formatter.string(from: day.id).capitalized
    }

    private var statusLabel: String {
        switch day.status {
        case .studied: "Dia com estudo"
        case .missed, .empty: "Sem registro"
        case .today: "Hoje"
        }
    }

    var body: some View {
        GlassPanel {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        DotMatrixText(text: "DIA \(day.dayNumber)", dot: 2.4, gap: 1.0, lit: Theme.accent)
                        Text(title)
                            .font(Theme.bodyFont)
                            .foregroundStyle(Theme.textPrimary)
                        Text(statusLabel)
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    Button("Fechar", action: onClose)
                        .buttonStyle(.plain)
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.muted)
                }

                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        section(
                            title: DayLogKind.completedStudy.sectionTitle,
                            rows: entries(of: .completedStudy)
                        )
                        section(
                            title: DayLogKind.review.sectionTitle,
                            rows: entries(of: .review)
                        )
                        goalsSection
                        focusSection
                        section(
                            title: DayLogKind.note.sectionTitle,
                            rows: entries(of: .note)
                        )

                        if isLoading {
                            Text("Carregando dia…")
                                .font(Theme.metaFont)
                                .foregroundStyle(Theme.muted)
                                .padding(.top, 8)
                        } else if isCompletelyEmpty {
                            Text("Nada registrado neste dia ainda.")
                                .font(Theme.bodyFont)
                                .foregroundStyle(Theme.muted)
                                .padding(.top, 8)
                        }
                    }
                }
            }
        }
    }

    private var isCompletelyEmpty: Bool {
        (log?.isEmpty ?? true) && completedGoals.isEmpty
    }

    private func entries(of kind: DayLogKind) -> [DayLogEntry] {
        (log?.entries ?? []).filter { $0.kind == kind }
    }

    @ViewBuilder
    private func section(title: String, rows: [DayLogEntry]) -> some View {
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text(title.uppercased())
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.accent)
                ForEach(rows) { row in
                    rowCard(title: row.title, detail: row.detail)
                }
            }
        }
    }

    private var goalsSection: some View {
        Group {
            if !completedGoals.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("METAS")
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.accent)
                    ForEach(completedGoals) { goal in
                        rowCard(title: goal.title, detail: goal.detail.isEmpty ? "Concluída" : goal.detail)
                    }
                }
            }
        }
    }

    private var focusSection: some View {
        Group {
            if let log, log.focusSessions > 0 {
                VStack(alignment: .leading, spacing: 8) {
                    Text("FOCO")
                        .font(Theme.metaFont)
                        .foregroundStyle(Theme.accent)
                    rowCard(
                        title: "\(log.focusSessions) pomodoro\(log.focusSessions == 1 ? "" : "s")",
                        detail: "\(log.focusMinutes) min de foco"
                    )
                    ForEach(entries(of: .pomodoro)) { row in
                        rowCard(title: row.title, detail: row.detail)
                    }
                }
            }
        }
    }

    private func rowCard(title: String, detail: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
            if !detail.isEmpty {
                Text(detail)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                    .lineLimit(2)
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
}

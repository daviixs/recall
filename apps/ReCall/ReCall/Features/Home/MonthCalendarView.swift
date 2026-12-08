import SwiftUI

struct MonthCalendarView: View {
    let days: [CalendarDay]
    let monthTitle: String
    var selectedDay: Date?
    var onSelectDay: ((CalendarDay) -> Void)?

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 4), count: 7)
    private let weekdays = ["S", "T", "Q", "Q", "S", "S", "D"]

    var body: some View {
        GlassPanel {
            VStack(alignment: .leading, spacing: 10) {
                DotMatrixText(text: "CALENDARIO", dot: 2.6, gap: 1.1, lit: Theme.accent)
                Text(monthTitle)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.textSecondary)
                Text("Clique num dia para ver o resumo")
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)

                LazyVGrid(columns: columns, spacing: 4) {
                    ForEach(Array(weekdays.enumerated()), id: \.offset) { _, label in
                        Text(label)
                            .font(Theme.metaFont)
                            .foregroundStyle(Theme.slate)
                            .frame(maxWidth: .infinity)
                    }
                    ForEach(days) { day in
                        dayCell(day)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)

                HStack(spacing: 12) {
                    legend(Theme.accent, "OK")
                    legend(Color.white.opacity(0.12), "SEM REGISTRO")
                    legend(Color.white.opacity(0.85), "HOJE")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func dayCell(_ day: CalendarDay) -> some View {
        let isSelected = day.inCurrentMonth
            && selectedDay.map { Calendar.current.isDate($0, inSameDayAs: day.id) } == true

        return Text("\(day.dayNumber)")
            .font(.system(size: 11, weight: day.status == .today || isSelected ? .bold : .medium, design: .monospaced))
            .foregroundStyle(foreground(for: day, selected: isSelected))
            .frame(maxWidth: .infinity)
            .frame(minHeight: 22)
            .aspectRatio(1.05, contentMode: .fit)
            .background(background(for: day, selected: isSelected))
            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .stroke(
                        isSelected ? Theme.accentSoft : (day.status == .today ? Theme.accent : .clear),
                        lineWidth: isSelected ? 1.6 : 1.2
                    )
            )
            .opacity(day.inCurrentMonth ? 1 : 0.25)
            .contentShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            .onTapGesture {
                guard day.inCurrentMonth else { return }
                onSelectDay?(day)
            }
    }

    private func foreground(for day: CalendarDay, selected: Bool) -> Color {
        if selected { return Theme.textPrimary }
        switch day.status {
        case .studied: return Theme.midnight
        case .today: return .white
        // Passado sem estudo (e legado `missed` da API): mesmo look neutro/transparente.
        case .empty, .missed: return Theme.textPrimary.opacity(0.75)
        }
    }

    private func background(for day: CalendarDay, selected: Bool) -> Color {
        guard day.inCurrentMonth else { return .clear }
        if selected { return Theme.accent.opacity(0.35) }
        switch day.status {
        case .studied: return Theme.accent
        case .today: return Theme.royal
        // Passado sem estudo fica transparente como dia normal.
        case .empty, .missed: return Color.white.opacity(0.06)
        }
    }

    private func legend(_ color: Color, _ text: String) -> some View {
        HStack(spacing: 5) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(text)
                .font(Theme.metaFont)
                .foregroundStyle(Theme.slate)
        }
    }
}

import type {
  CalendarDay,
  DayStatus,
  MonthGoal,
} from "../schemas/home.js";
import { listDaysWithEvents } from "../db/repos/day-log.js";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function monthTitlePt(year: number, month: number): string {
  const date = new Date(Date.UTC(year, month - 1, 1));
  const raw = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function buildMonthGoal(studiedDays: number, elapsedDays: number): MonthGoal {
  const safeElapsed = Math.max(elapsedDays, 1);
  const percent = Math.min(100, Math.round((studiedDays / safeElapsed) * 100));
  return {
    studiedDays,
    elapsedDays: safeElapsed,
    percent,
    summaryLabel: `${studiedDays} de ${safeElapsed} dias`,
  };
}

/** Dias (YYYY-MM-DD) com algum evento do usuário (estudo, revisão, Pomodoro…). */
export function loadStudiedDateKeys(userId: string): Set<string> {
  return new Set(listDaysWithEvents(userId));
}

export function buildVaultCalendar(options: {
  year: number;
  month: number;
  now?: Date;
  studiedKeys: Set<string>;
}): { days: CalendarDay[]; goal: MonthGoal; monthTitle: string } {
  const now = options.now ?? new Date();
  const { year, month, studiedKeys } = options;
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const isCurrentMonth = year === todayYear && month === todayMonth;

  const days: CalendarDay[] = [];
  const first = new Date(year, month - 1, 1);
  const mondayBasedIndex = (first.getDay() + 6) % 7;

  if (mondayBasedIndex > 0) {
    const prev = new Date(year, month - 1, 1 - mondayBasedIndex);
    for (let offset = 0; offset < mondayBasedIndex; offset += 1) {
      const d = new Date(prev);
      d.setDate(prev.getDate() + offset);
      days.push({
        date: toDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate()),
        dayNumber: d.getDate(),
        status: "empty",
        inCurrentMonth: false,
      });
    }
  }

  const daysInMonth = new Date(year, month, 0).getDate();

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = toDateKey(year, month, day);
    const hasStudy = studiedKeys.has(dateKey);
    let status: DayStatus;

    if (isCurrentMonth && day === todayDay) {
      status = "today";
    } else if (isCurrentMonth && day > todayDay) {
      status = "empty";
    } else if (
      year > todayYear ||
      (year === todayYear && month > todayMonth)
    ) {
      status = "empty";
    } else if (hasStudy) {
      status = "studied";
    } else {
      // Passado sem estudo: neutro (não marcar falha retrospectiva).
      status = "empty";
    }

    days.push({
      date: dateKey,
      dayNumber: day,
      status,
      inCurrentMonth: true,
    });
  }

  const elapsedDays = isCurrentMonth
    ? Math.max(todayDay, 1)
    : year < todayYear || (year === todayYear && month < todayMonth)
      ? daysInMonth
      : 1;

  // studiedCount acima já conta studied até hoje inclusive se houver pasta.
  // Para mês corrente: studied no intervalo 1..today.
  let goalStudied = 0;
  for (let day = 1; day <= (isCurrentMonth ? todayDay : daysInMonth); day += 1) {
    if (studiedKeys.has(toDateKey(year, month, day))) goalStudied += 1;
  }

  return {
    days,
    goal: buildMonthGoal(goalStudied, elapsedDays),
    monthTitle: monthTitlePt(year, month),
  };
}

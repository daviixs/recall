import { randomUUID } from "node:crypto";
import type {
  CalendarDay,
  DayStatus,
  HomeDashboard,
  MonthGoal,
  PlanEntry,
  StudyItem,
} from "../schemas/home.js";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function monthTitlePt(year: number, month: number): string {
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

function buildCalendar(now: Date): { days: CalendarDay[]; goal: MonthGoal; monthTitle: string } {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const todayDay = now.getDate();

  const studiedPattern = new Set([1, 2, 3, 5, 6, 8, 9, 10, 12, 13, 15, 16, 17, 19, 20, 22, 24, 25]);
  const missedPattern = new Set([4, 7, 11, 14, 18, 21, 23]);

  const days: CalendarDay[] = [];
  const first = new Date(year, month - 1, 1);
  // JS: 0 = Sunday. Monday-first padding like the Swift HomeViewModel.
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
  let studiedCount = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    let status: DayStatus;
    if (day === todayDay) {
      status = "today";
    } else if (day > todayDay) {
      status = "empty";
    } else if (studiedPattern.has(day)) {
      status = "studied";
      studiedCount += 1;
    } else if (missedPattern.has(day)) {
      status = "missed";
    } else {
      status = "empty";
    }

    days.push({
      date: toDateKey(year, month, day),
      dayNumber: day,
      status,
      inCurrentMonth: true,
    });
  }

  return {
    days,
    goal: buildMonthGoal(studiedCount, Math.max(todayDay - 1, 1)),
    monthTitle: monthTitlePt(year, month),
  };
}

/** App começa zerado: o usuário cria os próprios itens. */
function buildStudyItems(): StudyItem[] {
  return [];
}

function buildPlanEntries(): PlanEntry[] {
  return [
    {
      id: randomUUID(),
      title: "Revisão D+1",
      subtitle: "Classes de palavras",
      kind: "revisao",
      timeRange: null,
      isCollapsedGroup: false,
      collapsedCount: null,
    },
    {
      id: randomUUID(),
      title: "Revisão D+1",
      subtitle: "Concordância verbal",
      kind: "revisao",
      timeRange: null,
      isCollapsedGroup: false,
      collapsedCount: null,
    },
    {
      id: randomUUID(),
      title: "mais 3 revisões",
      subtitle: "",
      kind: "revisao",
      timeRange: null,
      isCollapsedGroup: true,
      collapsedCount: 3,
    },
    {
      id: randomUUID(),
      title: "Fase 0",
      subtitle: "Ler o edital de 2022 e marcar o que ainda não caiu",
      kind: "bloco",
      timeRange: "20:00 - 21:00",
      isCollapsedGroup: false,
      collapsedCount: null,
    },
    {
      id: randomUUID(),
      title: "Sessão de cards",
      subtitle: "Perguntas da LLM sobre as notas de hoje",
      kind: "sessao",
      timeRange: "21:10 - 21:40",
      isCollapsedGroup: false,
      collapsedCount: null,
    },
    {
      id: randomUUID(),
      title: "Leitura da noite",
      subtitle: "Machado de Assis — Dom Casmurro",
      kind: "bloco",
      timeRange: "22:40 - 22:55",
      isCollapsedGroup: false,
      collapsedCount: null,
    },
  ];
}

/** Estado em memória do dashboard Home (MVP até persistência / vault). */
export function createHomeState(now = new Date()): HomeDashboard {
  const { days, goal, monthTitle } = buildCalendar(now);
  return {
    monthTitle,
    monthGoal: goal,
    calendarDays: days,
    planProgressLabel: "0 de 2 atividades · 1h 15",
    planEntries: buildPlanEntries(),
    studyItems: buildStudyItems(),
  };
}

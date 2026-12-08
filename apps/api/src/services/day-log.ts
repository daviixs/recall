import { randomUUID } from "node:crypto";
import {
  insertDayEvent,
  listDayEvents,
  type DayEventKind,
} from "../db/repos/day-log.js";
import { listGoalRows, listCompletions } from "../db/repos/streak.js";
import type { DayDetail } from "../schemas/day-log.js";
import { toDateKey } from "./home-calendar.js";

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayDateKey(now = new Date()): string {
  return toDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function parseDateKey(
  raw: string,
): { year: number; month: number; day: number } | null {
  if (!DATE_KEY_RE.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { year: y, month: m, day: d };
}

export function recordDayEvent(userId: string, input: {
  kind: DayEventKind;
  title: string;
  detail?: string;
  day?: string;
  now?: Date;
}): void {
  const now = input.now ?? new Date();
  const day = input.day ?? todayDateKey(now);
  if (!DATE_KEY_RE.test(day)) return;

  insertDayEvent(userId, {
    id: randomUUID(),
    day,
    kind: input.kind,
    title: input.title.trim() || "Sem título",
    detail: (input.detail ?? "").trim(),
    created_at: now.toISOString(),
  });
}

function goalsCompletedOn(userId: string, day: string): DayDetail["completedGoals"] {
  const goals = listGoalRows(userId, false);
  const out: DayDetail["completedGoals"] = [];
  for (const goal of goals) {
    const days = listCompletions(userId, goal.id);
    if (days.includes(day)) {
      out.push({
        id: goal.id,
        title: goal.title,
        detail: goal.detail,
      });
    }
  }
  return out;
}

export async function getDayDetail(
  userId: string,
  dateKey: string,
): Promise<DayDetail | null> {
  if (!parseDateKey(dateKey)) return null;

  const events = listDayEvents(userId, dateKey);
  const entries = events.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    detail: row.detail,
    createdAt: row.created_at,
  }));

  const pomodoros = events.filter((e) => e.kind === "pomodoro");
  let focusMinutes = 0;
  for (const event of pomodoros) {
    const match = event.detail.match(/(\d+)\s*min/i);
    if (match?.[1]) focusMinutes += Number(match[1]);
  }

  const completedGoals = goalsCompletedOn(userId, dateKey);

  return {
    date: dateKey,
    // O vault só existe no Mac: o servidor não lê pastas nem arquivos do dia.
    dayFolder: null,
    entries,
    completedGoals,
    vaultNotes: [],
    focusSessions: pomodoros.length,
    focusMinutes,
  };
}

import { randomUUID } from "node:crypto";
import {
  insertDayEvent,
  listDayEvents,
  type DayEventKind,
} from "../db/repos/day-log.js";
import { listGoalRows, listCompletions } from "../db/repos/streak.js";
import type { DayDetail } from "../schemas/day-log.js";
import { toDateKey } from "./home-calendar.js";
import { listMarkdownInDay, listVaultDays } from "./vault.js";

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

/** YYYY-MM-DD → possíveis pastas DD-MM-YY / DD-MM-YYYY */
export function dayFoldersForDateKey(dateKey: string): string[] {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return [];
  const dd = String(parsed.day).padStart(2, "0");
  const mm = String(parsed.month).padStart(2, "0");
  const yyyy = String(parsed.year);
  const yy = yyyy.slice(-2);
  return [`${dd}-${mm}-${yy}`, `${dd}-${mm}-${yyyy}`];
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

async function resolveDayFolder(dateKey: string): Promise<string | null> {
  const candidates = dayFoldersForDateKey(dateKey);
  try {
    const { days } = await listVaultDays();
    const folders = new Set(days.map((d) => d.folder));
    for (const candidate of candidates) {
      if (folders.has(candidate)) return candidate;
    }
  } catch {
    // vault indisponível — sem pasta confirmada
  }
  return null;
}

async function vaultNotesForDay(
  dayFolder: string | null,
): Promise<DayDetail["vaultNotes"]> {
  if (!dayFolder) return [];
  try {
    const listed = await listMarkdownInDay(dayFolder);
    return listed.files.map((file) => ({
      name: file.name,
      relativePath: file.relativePath,
      preview: file.preview,
    }));
  } catch {
    return [];
  }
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

  const dayFolder = await resolveDayFolder(dateKey);
  const vaultNotes = await vaultNotesForDay(dayFolder);
  const completedGoals = goalsCompletedOn(userId, dateKey);

  return {
    date: dateKey,
    dayFolder,
    entries,
    completedGoals,
    vaultNotes,
    focusSessions: pomodoros.length,
    focusMinutes,
  };
}

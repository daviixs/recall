import { randomUUID } from "node:crypto";
import { assertOwner } from "../db/ownership.js";
import {
  addCompletion,
  getGoalRow,
  hasCompletion,
  insertGoal,
  listCompletions,
  listGoalRows,
  removeCompletion,
  updateGoalRow,
  type GoalRow,
} from "../db/repos/streak.js";
import { notFound } from "../http/errors.js";
import type {
  CreateGoalBody,
  StreakSummary,
  StudyGoal,
  UpdateGoalBody,
} from "../schemas/streak.js";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, delta: number): Date {
  const d = startOfDay(date);
  d.setDate(d.getDate() + delta);
  return d;
}

/** Espelha StreakViewModel.recalculateStreak do Swift. */
export function calculateStreak(
  completedDates: Set<string>,
  now = new Date(),
): number {
  let streak = 0;
  let cursor = startOfDay(now);
  const todayKey = toDayKey(cursor);

  if (!completedDates.has(todayKey)) {
    cursor = addDays(cursor, -1);
  }

  while (true) {
    const key = toDayKey(cursor);
    if (completedDates.has(key)) {
      streak += 1;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }

  return streak;
}

function toPublicGoal(
  row: GoalRow,
  completedDates: string[],
  todayKey: string,
): StudyGoal {
  return {
    id: row.id,
    title: row.title,
    detail: row.detail,
    targetPerWeek: row.target_per_week,
    currentStreak: row.current_streak,
    bestStreak: row.best_streak,
    completedDates,
    createdAt: row.created_at,
    isArchived: Boolean(row.is_archived),
    completedToday: completedDates.includes(todayKey),
  };
}

function loadGoal(userId: string, id: string, now = new Date()): StudyGoal {
  const row = getGoalRow(userId, id);
  if (!row) throw notFound("essa meta");
  const completedDates = listCompletions(userId, id);
  return toPublicGoal(row, completedDates, toDayKey(now));
}

/** 404 se não existe (ou está arquivada, quando `allowArchived` é falso), 403 se é de outro usuário. */
function ownedGoalRow(
  userId: string,
  id: string,
  allowArchived: boolean,
): GoalRow {
  assertOwner("goals", id, userId);
  const row = getGoalRow(userId, id);
  if (!row || (!allowArchived && row.is_archived)) throw notFound("essa meta");
  return row;
}

export function getStreakSummary(userId: string, now = new Date()): StreakSummary {
  const todayKey = toDayKey(now);
  const goals = listGoalRows(userId, false).map((row) =>
    toPublicGoal(row, listCompletions(userId, row.id), todayKey),
  );

  return {
    longestCurrentStreak: goals.reduce(
      (max, g) => Math.max(max, g.currentStreak),
      0,
    ),
    goalsHitToday: goals.filter((g) => g.completedToday).length,
    activeCount: goals.length,
    goals,
  };
}

export function createGoal(
  userId: string,
  body: CreateGoalBody,
  now = new Date(),
): StudyGoal {
  const id = randomUUID();
  const createdAt = now.toISOString();
  insertGoal(userId, {
    id,
    title: body.title.trim(),
    detail: (body.detail ?? "").trim(),
    target_per_week: body.targetPerWeek ?? 5,
    current_streak: 0,
    best_streak: 0,
    created_at: createdAt,
    is_archived: 0,
  });
  return loadGoal(userId, id, now);
}

export function updateGoal(
  userId: string,
  id: string,
  body: UpdateGoalBody,
  now = new Date(),
): StudyGoal {
  ownedGoalRow(userId, id, false);
  updateGoalRow(userId, id, {
    title: body.title?.trim(),
    detail: body.detail?.trim(),
    target_per_week: body.targetPerWeek,
  });
  return loadGoal(userId, id, now);
}

export function archiveGoal(
  userId: string,
  id: string,
  now = new Date(),
): StudyGoal {
  ownedGoalRow(userId, id, true);
  updateGoalRow(userId, id, { is_archived: 1 });
  return loadGoal(userId, id, now);
}

export function toggleGoalToday(
  userId: string,
  id: string,
  now = new Date(),
): StudyGoal {
  const row = ownedGoalRow(userId, id, false);

  const todayKey = toDayKey(now);
  if (hasCompletion(userId, id, todayKey)) {
    removeCompletion(userId, id, todayKey);
  } else {
    addCompletion(userId, id, todayKey);
  }

  const completed = listCompletions(userId, id);
  const streak = calculateStreak(new Set(completed), now);
  updateGoalRow(userId, id, {
    current_streak: streak,
    best_streak: Math.max(row.best_streak, streak),
  });

  return loadGoal(userId, id, now);
}

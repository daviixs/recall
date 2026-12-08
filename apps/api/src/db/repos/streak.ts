import { decrypt, encrypt } from "../../security/crypto.js";
import { getDb } from "../client.js";

/** `title`/`detail` já decifrados (cifra só dentro do repo). */
export type GoalRow = {
  id: string;
  title: string;
  detail: string;
  target_per_week: number;
  current_streak: number;
  best_streak: number;
  created_at: string;
  is_archived: number;
};

const GOAL_COLUMNS =
  "id, title, detail, target_per_week, current_streak, best_streak, created_at, is_archived";

function fromDb(row: GoalRow): GoalRow {
  return { ...row, title: decrypt(row.title), detail: decrypt(row.detail) };
}

export function listGoalRows(userId: string, includeArchived = false): GoalRow[] {
  const sql = includeArchived
    ? `SELECT ${GOAL_COLUMNS} FROM goals WHERE user_id = ? ORDER BY created_at DESC`
    : `SELECT ${GOAL_COLUMNS} FROM goals WHERE user_id = ? AND is_archived = 0
       ORDER BY created_at DESC`;
  const rows = getDb().prepare(sql).all(userId) as GoalRow[];
  return rows.map(fromDb);
}

export function getGoalRow(userId: string, id: string): GoalRow | null {
  const row = getDb()
    .prepare(`SELECT ${GOAL_COLUMNS} FROM goals WHERE id = ? AND user_id = ?`)
    .get(id, userId) as GoalRow | undefined;
  return row ? fromDb(row) : null;
}

export function insertGoal(userId: string, row: GoalRow): void {
  getDb()
    .prepare(
      `INSERT INTO goals (
         id, user_id, title, detail, target_per_week, current_streak, best_streak,
         created_at, is_archived
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id,
      userId,
      encrypt(row.title),
      encrypt(row.detail),
      row.target_per_week,
      row.current_streak,
      row.best_streak,
      row.created_at,
      row.is_archived,
    );
}

export function updateGoalRow(
  userId: string,
  id: string,
  patch: {
    title?: string;
    detail?: string;
    target_per_week?: number;
    current_streak?: number;
    best_streak?: number;
    is_archived?: number;
  },
): void {
  const current = getGoalRow(userId, id);
  if (!current) return;
  getDb()
    .prepare(
      `UPDATE goals SET
         title = ?,
         detail = ?,
         target_per_week = ?,
         current_streak = ?,
         best_streak = ?,
         is_archived = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(
      encrypt(patch.title ?? current.title),
      encrypt(patch.detail ?? current.detail),
      patch.target_per_week ?? current.target_per_week,
      patch.current_streak ?? current.current_streak,
      patch.best_streak ?? current.best_streak,
      patch.is_archived ?? current.is_archived,
      id,
      userId,
    );
}

export function listCompletions(userId: string, goalId: string): string[] {
  const rows = getDb()
    .prepare(
      `SELECT day FROM goal_completions
       WHERE goal_id = ? AND user_id = ? ORDER BY day DESC`,
    )
    .all(goalId, userId) as Array<{ day: string }>;
  return rows.map((r) => r.day);
}

export function hasCompletion(userId: string, goalId: string, day: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT 1 AS ok FROM goal_completions
       WHERE goal_id = ? AND user_id = ? AND day = ?`,
    )
    .get(goalId, userId, day) as { ok: number } | undefined;
  return Boolean(row);
}

/** Chame só depois de `assertOwner("goals", goalId, userId)`. */
export function addCompletion(userId: string, goalId: string, day: string): void {
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO goal_completions (goal_id, user_id, day) VALUES (?, ?, ?)`,
    )
    .run(goalId, userId, day);
}

export function removeCompletion(userId: string, goalId: string, day: string): void {
  getDb()
    .prepare(
      "DELETE FROM goal_completions WHERE goal_id = ? AND user_id = ? AND day = ?",
    )
    .run(goalId, userId, day);
}

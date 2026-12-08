import { decrypt, encrypt } from "../../security/crypto.js";
import { getDb } from "../client.js";

export type DayEventKind =
  | "completedStudy"
  | "review"
  | "pomodoro"
  | "note";

export type DayEventRow = {
  id: string;
  day: string;
  kind: DayEventKind;
  title: string;
  detail: string;
  created_at: string;
};

export function insertDayEvent(userId: string, row: DayEventRow): void {
  getDb()
    .prepare(
      `INSERT INTO day_events (id, user_id, day, kind, title, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id,
      userId,
      row.day,
      row.kind,
      encrypt(row.title),
      encrypt(row.detail),
      row.created_at,
    );
}

/** Eventos do usuário num dia (`YYYY-MM-DD`), mais novos primeiro; title/detail decifrados. */
export function listDayEvents(userId: string, day: string): DayEventRow[] {
  const rows = getDb()
    .prepare(
      `SELECT id, day, kind, title, detail, created_at FROM day_events
       WHERE user_id = ? AND day = ?
       ORDER BY created_at DESC`,
    )
    .all(userId, day) as DayEventRow[];
  return rows.map((row) => ({
    ...row,
    title: decrypt(row.title),
    detail: decrypt(row.detail),
  }));
}

/** Dias (`YYYY-MM-DD`) com pelo menos um evento do usuário. */
export function listDaysWithEvents(userId: string): string[] {
  const rows = getDb()
    .prepare("SELECT DISTINCT day FROM day_events WHERE user_id = ?")
    .all(userId) as { day: string }[];
  return rows.map((row) => row.day);
}

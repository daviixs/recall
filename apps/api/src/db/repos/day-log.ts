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
      row.title,
      row.detail,
      row.created_at,
    );
}

export function listDayEvents(day: string): DayEventRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM day_events
       WHERE day = ?
       ORDER BY created_at DESC`,
    )
    .all(day) as DayEventRow[];
}

/** Dias (`YYYY-MM-DD`) com pelo menos um evento do usuário. */
export function listDaysWithEvents(userId: string): string[] {
  const rows = getDb()
    .prepare("SELECT DISTINCT day FROM day_events WHERE user_id = ?")
    .all(userId) as { day: string }[];
  return rows.map((row) => row.day);
}

import { randomUUID } from "node:crypto";
import { getDb } from "../client.js";

export const APP_EVENT_TYPES = [
  "app_install",
  "app_open",
  "register",
  "login",
] as const;

export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export type AppEventRow = {
  id: string;
  type: AppEventType;
  installId: string | null;
  userId: string | null;
  createdAt: string;
};

export type EventCounts = Record<AppEventType, number>;

export type StatsWindow = {
  today: EventCounts;
  d7: EventCounts;
  d30: EventCounts;
  all: EventCounts;
};

function emptyCounts(): EventCounts {
  return {
    app_install: 0,
    app_open: 0,
    register: 0,
    login: 0,
  };
}

function isoDaysAgo(days: number, now = new Date()): string {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

function startOfUtcDay(now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

function countSince(sinceIso: string | null): EventCounts {
  const counts = emptyCounts();
  const db = getDb();
  const rows = (
    sinceIso
      ? (db
          .prepare(
            `SELECT type, COUNT(*) AS n FROM app_events
             WHERE created_at >= ?
             GROUP BY type`,
          )
          .all(sinceIso) as Array<{ type: string; n: number }>)
      : (db
          .prepare(`SELECT type, COUNT(*) AS n FROM app_events GROUP BY type`)
          .all() as Array<{ type: string; n: number }>)
  );
  for (const row of rows) {
    if ((APP_EVENT_TYPES as readonly string[]).includes(row.type)) {
      counts[row.type as AppEventType] = row.n;
    }
  }
  return counts;
}

export function insertAppEvent(input: {
  type: AppEventType;
  installId?: string | null;
  userId?: string | null;
  createdAt?: string;
}): AppEventRow {
  const row: AppEventRow = {
    id: randomUUID(),
    type: input.type,
    installId: input.installId ?? null,
    userId: input.userId ?? null,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  getDb()
    .prepare(
      `INSERT INTO app_events (id, type, install_id, user_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(row.id, row.type, row.installId, row.userId, row.createdAt);
  return row;
}

/** `true` se inseriu; `false` se já existia install para este installId. */
export function insertInstallOnce(installId: string): boolean {
  const existing = getDb()
    .prepare(
      `SELECT 1 AS ok FROM app_events
       WHERE type = 'app_install' AND install_id = ?
       LIMIT 1`,
    )
    .get(installId) as { ok: number } | undefined;
  if (existing) return false;
  insertAppEvent({ type: "app_install", installId });
  return true;
}

export function statsSummary(now = new Date()): StatsWindow {
  return {
    today: countSince(startOfUtcDay(now)),
    d7: countSince(isoDaysAgo(7, now)),
    d30: countSince(isoDaysAgo(30, now)),
    all: countSince(null),
  };
}

export function listRecentAppEvents(limit = 50): AppEventRow[] {
  const safe = Math.min(Math.max(limit, 1), 200);
  const rows = getDb()
    .prepare(
      `SELECT id, type, install_id AS installId, user_id AS userId, created_at AS createdAt
       FROM app_events
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(safe) as Array<{
    id: string;
    type: AppEventType;
    installId: string | null;
    userId: string | null;
    createdAt: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    installId: row.installId,
    userId: null, // sem PII no painel
    createdAt: row.createdAt,
  }));
}

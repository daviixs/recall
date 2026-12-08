import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { closeDb, getDb, initDb } from "./client.js";

function columns(db: DatabaseSync, table: string): string[] {
  return (
    db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  ).map((row) => row.name);
}

function count(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
    n: number;
  };
  return row.n;
}

function tableExists(db: DatabaseSync, table: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) !== undefined
  );
}

function insertUser(db: DatabaseSync, id: string): void {
  db.prepare(
    `INSERT INTO users (id, email_hash, email_enc, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, `hash-${id}`, "v1:a:b:c", "scrypt$1$1$1$a$b", "2026-12-08");
}

describe("migrate v2", () => {
  let tmp: string;

  beforeEach(() => {
    closeDb();
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recall-migrate-"));
    process.env.DATA_DIR = tmp;
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("apaga tabelas antigas e cria schema v2 com user_id", () => {
    const legacy = new DatabaseSync(path.join(tmp, "recall.sqlite"));
    legacy.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE study_items (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        column TEXT NOT NULL
      );
      INSERT INTO study_items VALUES ('i1', 'antigo', '', 'todo');
      INSERT INTO settings VALUES ('vault_root', '/x');
    `);
    legacy.close();

    const db = initDb();

    const version = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    assert.equal(version.user_version, 3);
    assert.ok(tableExists(db, "app_events"));
    assert.ok(columns(db, "study_items").includes("user_id"));
    assert.equal(count(db, "study_items"), 0);
    assert.equal(tableExists(db, "settings"), false);

    for (const table of [
      "study_notes",
      "flash_cards",
      "goals",
      "goal_completions",
      "day_events",
      "pomodoro",
    ]) {
      assert.ok(columns(db, table).includes("user_id"), table);
    }
    assert.equal(columns(db, "pomodoro").includes("id"), false);
    assert.deepEqual(columns(db, "user_llm"), [
      "user_id",
      "provider",
      "models_json",
      "api_keys_enc",
    ]);
  });

  it("apagar usuário apaga sessões e dados (cascade)", () => {
    const db = initDb();
    insertUser(db, "u1");
    insertUser(db, "u2");
    db.prepare(
      `INSERT INTO sessions (id, user_id, refresh_hash, expires_at, created_at)
       VALUES ('s1', 'u1', 'rh1', '2027-01-01', '2026-12-08')`,
    ).run();
    db.prepare(
      `INSERT INTO study_items (id, user_id, title, detail, column)
       VALUES ('i1', 'u1', 't', 'd', 'todo'), ('i2', 'u2', 't', 'd', 'todo')`,
    ).run();
    db.prepare(
      `INSERT INTO study_notes (id, user_id, title, body, source_path, day_folder)
       VALUES ('n1', 'u1', 't', 'b', 'p', '08-12-2026')`,
    ).run();
    db.prepare(
      `INSERT INTO flash_cards (
         id, user_id, kind, question, reference_answer, options_json, note_id,
         source_path, interval_days, ease, repetitions, due_date
       ) VALUES ('c1', 'u1', 'open', 'q', 'r', '[]', 'n1', 'p', 0, 2.5, 0, '2026-12-08')`,
    ).run();
    db.prepare(
      `INSERT INTO pomodoro (
         user_id, focus_minutes, break_minutes, phase, remaining_seconds,
         is_running, completed_focus_sessions
       ) VALUES ('u1', 25, 5, 'focus', 1500, 0, 0)`,
    ).run();

    db.prepare("DELETE FROM users WHERE id = 'u1'").run();

    assert.equal(count(db, "sessions"), 0);
    assert.equal(count(db, "study_notes"), 0);
    assert.equal(count(db, "flash_cards"), 0);
    assert.equal(count(db, "pomodoro"), 0);
    const items = db.prepare("SELECT id FROM study_items").all() as Array<{
      id: string;
    }>;
    assert.deepEqual(
      items.map((row) => row.id),
      ["i2"],
    );
  });

  it("é idempotente: rodar de novo não apaga dados v2", () => {
    const db = initDb();
    insertUser(db, "u1");
    db.prepare(
      `INSERT INTO study_items (id, user_id, title, detail, column)
       VALUES ('i1', 'u1', 't', 'd', 'todo')`,
    ).run();
    closeDb();

    initDb();
    assert.equal(count(getDb(), "users"), 1);
    assert.equal(count(getDb(), "study_items"), 1);
  });
});

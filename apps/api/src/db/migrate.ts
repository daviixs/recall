import type { DatabaseSync } from "node:sqlite";

export const SCHEMA_VERSION = 3;

// Filhos antes dos pais, para o DROP não esbarrar em foreign keys.
const LEGACY_TABLES = [
  "app_events",
  "goal_completions",
  "flash_cards",
  "day_events",
  "pomodoro",
  "goals",
  "study_notes",
  "study_items",
  "settings",
  "user_llm",
  "sessions",
  "users",
];

const SCHEMA_V2 = `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email_hash TEXT UNIQUE NOT NULL,
    email_enc TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_hash TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions (user_id);

  CREATE TABLE user_llm (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'openrouter',
    models_json TEXT NOT NULL DEFAULT '{}',
    api_keys_enc TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE study_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    column TEXT NOT NULL CHECK (column IN ('todo', 'doing', 'done'))
  );
  CREATE INDEX idx_study_items_user ON study_items (user_id);

  CREATE TABLE study_notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    source_path TEXT NOT NULL,
    day_folder TEXT NOT NULL
  );
  CREATE INDEX idx_study_notes_user ON study_notes (user_id);

  CREATE TABLE flash_cards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('open', 'closed')),
    question TEXT NOT NULL,
    reference_answer TEXT NOT NULL,
    options_json TEXT NOT NULL,
    note_id TEXT,
    source_path TEXT NOT NULL,
    interval_days INTEGER NOT NULL,
    ease REAL NOT NULL,
    repetitions INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    last_reviewed_at TEXT,
    last_user_answer TEXT,
    last_feedback TEXT,
    queue TEXT NOT NULL DEFAULT 'new',
    learning_step INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (note_id) REFERENCES study_notes(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_flash_cards_user ON flash_cards (user_id);

  CREATE TABLE pomodoro (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    focus_minutes INTEGER NOT NULL,
    break_minutes INTEGER NOT NULL,
    phase TEXT NOT NULL,
    remaining_seconds INTEGER NOT NULL,
    is_running INTEGER NOT NULL,
    selected_task_id TEXT,
    completed_focus_sessions INTEGER NOT NULL,
    ends_at_ms INTEGER
  );

  CREATE TABLE goals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    target_per_week INTEGER NOT NULL,
    current_streak INTEGER NOT NULL,
    best_streak INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    is_archived INTEGER NOT NULL
  );
  CREATE INDEX idx_goals_user ON goals (user_id);

  CREATE TABLE goal_completions (
    goal_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    PRIMARY KEY (goal_id, day),
    FOREIGN KEY (goal_id) REFERENCES goals(id) ON DELETE CASCADE
  );
  CREATE INDEX idx_goal_completions_user ON goal_completions (user_id);

  CREATE TABLE day_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (
      kind IN ('completedStudy', 'review', 'pomodoro', 'note')
    ),
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_day_events_user ON day_events (user_id);
  CREATE INDEX idx_day_events_user_day
    ON day_events (user_id, day, created_at DESC);
`;

const SCHEMA_V3 = `
  CREATE TABLE IF NOT EXISTS app_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (
      type IN ('app_install', 'app_open', 'register', 'login')
    ),
    install_id TEXT,
    user_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_app_events_type_created
    ON app_events (type, created_at);
  CREATE INDEX IF NOT EXISTS idx_app_events_install_type
    ON app_events (install_id, type);
`;

function userVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  return row.user_version;
}

/**
 * Schema v2: dados com dono (`user_id`). Bancos anteriores a v2 são de teste:
 * wipe + recreate. v3 adiciona `app_events` sem apagar dados v2.
 */
export function migrate(db: DatabaseSync): void {
  const version = userVersion(db);
  if (version >= SCHEMA_VERSION) return;

  db.exec("BEGIN IMMEDIATE");
  try {
    if (version < 2) {
      for (const table of LEGACY_TABLES) {
        db.exec(`DROP TABLE IF EXISTS ${table}`);
      }
      db.exec(SCHEMA_V2);
      db.exec("PRAGMA user_version = 2");
    }

    if (userVersion(db) < 3) {
      db.exec(SCHEMA_V3);
      db.exec("PRAGMA user_version = 3");
    }

    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // SQLite pode já ter desfeito a transação; preserva o erro original.
    }
    throw err;
  }
}

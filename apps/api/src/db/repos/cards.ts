import type { CardQueue, FlashCard, StudyNote } from "../../schemas/cards.js";
import { inferQueue } from "../../services/anki-sm2.js";
import { decrypt, encrypt } from "../../security/crypto.js";
import { getDb } from "../client.js";

type NoteRow = {
  id: string;
  title: string;
  body: string;
  source_path: string;
  day_folder: string;
};

type CardRow = {
  id: string;
  kind: "open" | "closed";
  question: string;
  reference_answer: string;
  options_json: string;
  note_id: string | null;
  source_path: string;
  interval_days: number;
  ease: number;
  repetitions: number;
  due_date: string;
  last_reviewed_at: string | null;
  last_user_answer: string | null;
  last_feedback: string | null;
  queue?: string | null;
  learning_step?: number | null;
  lapses?: number | null;
};

const CARD_COLUMNS = `id, kind, question, reference_answer, options_json, note_id, source_path,
  interval_days, ease, repetitions, due_date, last_reviewed_at,
  last_user_answer, last_feedback, queue, learning_step, lapses`;

function encryptNullable(value: string | null): string | null {
  return value === null ? null : encrypt(value);
}

function decryptNullable(value: string | null): string | null {
  return value === null ? null : decrypt(value);
}

function mapNote(row: NoteRow): StudyNote {
  return {
    id: row.id,
    title: decrypt(row.title),
    body: decrypt(row.body),
    sourcePath: row.source_path,
    dayFolder: row.day_folder,
  };
}

function mapCard(row: CardRow): FlashCard {
  const intervalDays = row.interval_days;
  const repetitions = row.repetitions;
  const queue = inferQueue({
    queue: (row.queue as CardQueue | null | undefined) ?? null,
    intervalDays,
    repetitions,
  });

  return {
    id: row.id,
    kind: row.kind,
    question: decrypt(row.question),
    referenceAnswer: decrypt(row.reference_answer),
    options: JSON.parse(decrypt(row.options_json)) as string[],
    noteId: row.note_id,
    sourcePath: row.source_path,
    intervalDays,
    ease: row.ease,
    repetitions,
    dueDate: row.due_date,
    lastReviewedAt: row.last_reviewed_at,
    lastUserAnswer: decryptNullable(row.last_user_answer),
    lastFeedback: decryptNullable(row.last_feedback),
    queue,
    learningStep: row.learning_step ?? 0,
    lapses: row.lapses ?? 0,
  };
}

/** Notas do usuário, ordenadas por pasta do dia (título é cifrado → ordem estável por rowid). */
export function listNotes(userId: string): StudyNote[] {
  const rows = getDb()
    .prepare(
      `SELECT id, title, body, source_path, day_folder FROM study_notes
       WHERE user_id = ?
       ORDER BY day_folder, rowid`,
    )
    .all(userId) as NoteRow[];
  return rows.map(mapNote);
}

/** Cards do usuário, por data de revisão. */
export function listCards(userId: string): FlashCard[] {
  const rows = getDb()
    .prepare(
      `SELECT ${CARD_COLUMNS} FROM flash_cards
       WHERE user_id = ?
       ORDER BY due_date, rowid`,
    )
    .all(userId) as CardRow[];
  return rows.map(mapCard);
}

export function getCard(userId: string, id: string): FlashCard | null {
  const row = getDb()
    .prepare(`SELECT ${CARD_COLUMNS} FROM flash_cards WHERE id = ? AND user_id = ?`)
    .get(id, userId) as CardRow | undefined;
  return row ? mapCard(row) : null;
}

/** `source_path` dos cards do usuário (em claro; usado na dificuldade do pacote). */
export function listCardSourcePaths(userId: string): string[] {
  const rows = getDb()
    .prepare("SELECT source_path FROM flash_cards WHERE user_id = ?")
    .all(userId) as { source_path: string }[];
  return rows.map((row) => row.source_path);
}

export function upsertNote(userId: string, note: StudyNote): void {
  // `WHERE user_id = excluded.user_id`: um id de outro usuário nunca é sobrescrito.
  getDb()
    .prepare(
      `INSERT INTO study_notes (id, user_id, title, body, source_path, day_folder)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         body = excluded.body,
         source_path = excluded.source_path,
         day_folder = excluded.day_folder
       WHERE study_notes.user_id = excluded.user_id`,
    )
    .run(
      note.id,
      userId,
      encrypt(note.title),
      encrypt(note.body),
      note.sourcePath,
      note.dayFolder,
    );
}

export function upsertCard(userId: string, card: FlashCard): void {
  getDb()
    .prepare(
      `INSERT INTO flash_cards (
         id, user_id, kind, question, reference_answer, options_json, note_id, source_path,
         interval_days, ease, repetitions, due_date, last_reviewed_at,
         last_user_answer, last_feedback, queue, learning_step, lapses
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         question = excluded.question,
         reference_answer = excluded.reference_answer,
         options_json = excluded.options_json,
         note_id = excluded.note_id,
         source_path = excluded.source_path,
         interval_days = excluded.interval_days,
         ease = excluded.ease,
         repetitions = excluded.repetitions,
         due_date = excluded.due_date,
         last_reviewed_at = excluded.last_reviewed_at,
         last_user_answer = excluded.last_user_answer,
         last_feedback = excluded.last_feedback,
         queue = excluded.queue,
         learning_step = excluded.learning_step,
         lapses = excluded.lapses
       WHERE flash_cards.user_id = excluded.user_id`,
    )
    .run(
      card.id,
      userId,
      card.kind,
      encrypt(card.question),
      encrypt(card.referenceAnswer),
      encrypt(JSON.stringify(card.options)),
      card.noteId,
      card.sourcePath,
      card.intervalDays,
      card.ease,
      card.repetitions,
      card.dueDate,
      card.lastReviewedAt,
      encryptNullable(card.lastUserAnswer),
      encryptNullable(card.lastFeedback),
      card.queue ?? "new",
      card.learningStep ?? 0,
      card.lapses ?? 0,
    );
}

/** Apaga cards e notas do usuário. */
export function deleteUserCardsLibrary(userId: string): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM flash_cards WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM study_notes WHERE user_id = ?").run(userId);
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // preserva o erro original
    }
    throw err;
  }
}

export function appendPack(userId: string, note: StudyNote, cards: FlashCard[]): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    upsertNote(userId, note);
    for (const card of cards) upsertCard(userId, card);
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // preserva o erro original
    }
    throw err;
  }
}

import type { StudyColumn, StudyItem } from "../../schemas/home.js";
import { decrypt, encrypt } from "../../security/crypto.js";
import { getDb } from "../client.js";

type ItemRow = {
  id: string;
  title: string;
  detail: string;
  column: StudyColumn;
};

function fromRow(row: ItemRow): StudyItem {
  return {
    id: row.id,
    title: decrypt(row.title),
    detail: decrypt(row.detail),
    column: row.column,
  };
}

/** Itens do usuário, mais novos primeiro. */
export function listStudyItemRows(userId: string): StudyItem[] {
  const rows = getDb()
    .prepare(
      `SELECT id, title, detail, column FROM study_items
       WHERE user_id = ?
       ORDER BY rowid DESC`,
    )
    .all(userId) as ItemRow[];
  return rows.map(fromRow);
}

export function getStudyItemRow(userId: string, id: string): StudyItem | null {
  const row = getDb()
    .prepare(
      `SELECT id, title, detail, column FROM study_items
       WHERE id = ? AND user_id = ?`,
    )
    .get(id, userId) as ItemRow | undefined;
  return row ? fromRow(row) : null;
}

export function insertStudyItem(userId: string, item: StudyItem): void {
  getDb()
    .prepare(
      `INSERT INTO study_items (id, user_id, title, detail, column)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(item.id, userId, encrypt(item.title), encrypt(item.detail), item.column);
}

export function updateStudyItemRow(userId: string, item: StudyItem): void {
  getDb()
    .prepare(
      `UPDATE study_items SET title = ?, detail = ?, column = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(encrypt(item.title), encrypt(item.detail), item.column, item.id, userId);
}

export function deleteStudyItemRow(userId: string, id: string): boolean {
  const result = getDb()
    .prepare("DELETE FROM study_items WHERE id = ? AND user_id = ?")
    .run(id, userId);
  return Number(result.changes) > 0;
}

export function deleteAllStudyItems(userId: string): void {
  getDb().prepare("DELETE FROM study_items WHERE user_id = ?").run(userId);
}

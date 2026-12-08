import { forbidden, notFound } from "../http/errors.js";
import { getDb } from "./client.js";

export type OwnedTable = "study_items" | "study_notes" | "flash_cards" | "goals";

/** Union fixa → SQL fixo: o nome da tabela nunca vem da entrada do usuário. */
const OWNER_QUERIES: Record<OwnedTable, { sql: string; what: string }> = {
  study_items: { sql: "SELECT user_id FROM study_items WHERE id = ?", what: "essa tarefa" },
  study_notes: { sql: "SELECT user_id FROM study_notes WHERE id = ?", what: "essa nota" },
  flash_cards: { sql: "SELECT user_id FROM flash_cards WHERE id = ?", what: "esse cartão" },
  goals: { sql: "SELECT user_id FROM goals WHERE id = ?", what: "essa meta" },
};

/** Sem linha → 404 `nao_encontrado`; linha de outro usuário → 403 `sem_permissao`. */
export function assertOwner(table: OwnedTable, id: string, userId: string): void {
  const query = OWNER_QUERIES[table];
  const row = getDb().prepare(query.sql).get(id) as { user_id: string } | undefined;
  if (!row) throw notFound(query.what);
  if (row.user_id !== userId) throw forbidden();
}

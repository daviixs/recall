import { randomUUID } from "node:crypto";
import { getDb } from "../db/client.js";
import { conflict } from "../http/errors.js";
import { decrypt, emailHash, encrypt } from "../security/crypto.js";

export type PublicUser = { id: string; email: string };

type UserRow = {
  id: string;
  email_enc: string;
  password_hash: string;
};

/** trim + minúsculas: a mesma forma usada no cadastro, no login e no hash de busca. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

export function createUser(email: string, passwordHash: string): PublicUser {
  const normalized = normalizeEmail(email);
  const id = randomUUID();
  try {
    getDb()
      .prepare(
        `INSERT INTO users (id, email_hash, email_enc, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, emailHash(normalized), encrypt(normalized), passwordHash, new Date().toISOString());
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("email_em_uso", "Este e-mail já tem conta.");
    throw err;
  }
  return { id, email: normalized };
}

export function findUserByEmail(
  email: string,
): { id: string; email: string; passwordHash: string } | null {
  const row = getDb()
    .prepare("SELECT id, email_enc, password_hash FROM users WHERE email_hash = ?")
    .get(emailHash(normalizeEmail(email))) as UserRow | undefined;
  if (!row) return null;
  return { id: row.id, email: decrypt(row.email_enc), passwordHash: row.password_hash };
}

export function findUserById(id: string): PublicUser | null {
  const row = getDb()
    .prepare("SELECT id, email_enc, password_hash FROM users WHERE id = ?")
    .get(id) as UserRow | undefined;
  if (!row) return null;
  return { id: row.id, email: decrypt(row.email_enc) };
}

/** Só para conferir a senha (ex.: apagar conta). Nunca devolver ao cliente. */
export function findPasswordHashById(id: string): string | null {
  const row = getDb().prepare("SELECT password_hash FROM users WHERE id = ?").get(id) as
    | { password_hash: string }
    | undefined;
  return row?.password_hash ?? null;
}

/** Apaga o usuário; sessões e dados saem em cascata (FK ON DELETE CASCADE). */
export function deleteUser(id: string): void {
  getDb().prepare("DELETE FROM users WHERE id = ?").run(id);
}

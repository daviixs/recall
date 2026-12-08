import { randomUUID } from "node:crypto";
import { sign, verify } from "hono/jwt";
import { getDb } from "../db/client.js";
import { unauthorized } from "../http/errors.js";
import { randomToken, sha256 } from "../security/crypto.js";
import { jwtSecret } from "../security/env.js";

export const ACCESS_TTL_SEC = 900;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type TokenPair = { accessToken: string; refreshToken: string; expiresIn: 900 };

type SessionRow = {
  id: string;
  user_id: string;
  expires_at: string;
  revoked_at: string | null;
};

function sessionExpired(): never {
  throw unauthorized("sessao_expirada", "Sua sessão expirou. Entre de novo.");
}

/** Cria a sessão no banco (só o SHA-256 do refresh) e devolve o refresh em claro. */
function createSession(userId: string, now: Date): string {
  const refreshToken = randomToken(32);
  getDb()
    .prepare(
      `INSERT INTO sessions (id, user_id, refresh_hash, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
    )
    .run(
      randomUUID(),
      userId,
      sha256(refreshToken),
      new Date(now.getTime() + REFRESH_TTL_MS).toISOString(),
      now.toISOString(),
    );
  return refreshToken;
}

async function signAccess(userId: string): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return sign({ sub: userId, iat, exp: iat + ACCESS_TTL_SEC }, jwtSecret(), "HS256");
}

export async function issueTokens(userId: string): Promise<TokenPair> {
  const refreshToken = createSession(userId, new Date());
  const accessToken = await signAccess(userId);
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SEC };
}

/**
 * Troca o refresh por um par novo (o antigo fica revogado).
 * Reuso de refresh já revogado → revoga todas as sessões do usuário.
 * Toda a parte de banco é síncrona: duas chamadas com o mesmo token não intercalam.
 */
export async function rotateRefresh(
  refreshToken: string,
): Promise<{ userId: string } & TokenPair> {
  const db = getDb();
  const row = db
    .prepare("SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE refresh_hash = ?")
    .get(sha256(refreshToken)) as SessionRow | undefined;
  if (!row) sessionExpired();

  const now = new Date();
  const nowIso = now.toISOString();

  if (row.revoked_at !== null) {
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(
      nowIso,
      row.user_id,
    );
    sessionExpired();
  }
  if (Date.parse(row.expires_at) <= now.getTime()) {
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(nowIso, row.id);
    sessionExpired();
  }

  let newRefresh = "";
  db.exec("BEGIN");
  try {
    const revoked = db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
      .run(nowIso, row.id);
    if (Number(revoked.changes) !== 1) sessionExpired();
    newRefresh = createSession(row.user_id, now);
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // preserva o erro original
    }
    throw err;
  }

  const accessToken = await signAccess(row.user_id);
  return { userId: row.user_id, accessToken, refreshToken: newRefresh, expiresIn: ACCESS_TTL_SEC };
}

/** Revoga a sessão desse refresh. Token desconhecido ou já revogado: não faz nada. */
export function revokeRefresh(refreshToken: string): void {
  getDb()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE refresh_hash = ? AND revoked_at IS NULL")
    .run(new Date().toISOString(), sha256(refreshToken));
}

export async function verifyAccessToken(token: string): Promise<{ userId: string }> {
  try {
    const payload = await verify(token, jwtSecret(), "HS256");
    if (
      typeof payload.sub === "string" &&
      payload.sub.length > 0 &&
      typeof payload.exp === "number"
    ) {
      return { userId: payload.sub };
    }
  } catch {
    // assinatura inválida, expirado, malformado: tudo vira a mesma resposta
  }
  throw unauthorized("token_invalido", "Entre na sua conta para continuar.");
}

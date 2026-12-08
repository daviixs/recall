import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app } from "../app.js";
import { resetRateLimits } from "../auth/rate-limit.js";
import { closeDb, initDb } from "../db/client.js";
import { assertSecurityEnv } from "../security/env.js";

export const TEST_JWT_SECRET = "segredo-de-teste-com-mais-de-32-bytes!!";
export const TEST_DATA_KEY = Buffer.alloc(32, 7).toString("base64");
export const TEST_PASSWORD = "senha-de-teste-123";

/**
 * Banco SQLite novo num DATA_DIR temporário, `NODE_ENV=test`, segredos fixos e
 * rate limit zerado. Devolve a função de limpeza (chame no `after`/`afterEach`).
 */
export function setupTestDb(): () => void {
  closeDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recall-test-"));
  process.env.NODE_ENV = "test";
  process.env.DATA_DIR = dir;
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.DATA_ENCRYPTION_KEY = TEST_DATA_KEY;
  assertSecurityEnv();
  initDb();
  resetRateLimits();
  return () => {
    closeDb();
    resetRateLimits();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}

/** Cria uma conta via `POST /api/auth/registrar` e devolve os tokens. */
export async function registerUser(
  email = `user-${randomUUID()}@teste.dev`,
): Promise<{ token: string; refreshToken: string; userId: string }> {
  const res = await app.request("/api/auth/registrar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, senha: TEST_PASSWORD }),
  });
  assert.equal(res.status, 201, `registrar falhou: ${res.status}`);
  const body = (await res.json()) as {
    user: { id: string; email: string };
    accessToken: string;
    refreshToken: string;
  };
  return { token: body.accessToken, refreshToken: body.refreshToken, userId: body.user.id };
}

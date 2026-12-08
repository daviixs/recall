import type { MiddlewareHandler } from "hono";
import { getDb } from "../db/client.js";
import { type AppEnv, unauthorized } from "../http/errors.js";
import { verifyAccessToken } from "./tokens.js";

/** Rotas de `/api/*` que não exigem token. */
const PUBLIC_API_PATHS = new Set([
  "/api/auth/registrar",
  "/api/auth/login",
  "/api/auth/refresh",
  "/api/auth/logout",
  "/api/telemetry/event",
]);

export function isPublicApiPath(path: string): boolean {
  const trimmed = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return PUBLIC_API_PATHS.has(trimmed);
}

/** Exige `Authorization: Bearer <jwt>` e põe `userId` no contexto. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) throw unauthorized();
  const { userId } = await verifyAccessToken(match[1]!);
  // Conta apagada com token ainda dentro dos 15 min: não deixa passar.
  if (!getDb().prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) {
    throw unauthorized("token_invalido", "Entre na sua conta para continuar.");
  }
  c.set("userId", userId);
  await next();
};

/** `requireAuth` em `/api/*`, menos as rotas públicas de auth. */
export const requireAuthForApi: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (isPublicApiPath(c.req.path)) return next();
  return requireAuth(c, next);
};

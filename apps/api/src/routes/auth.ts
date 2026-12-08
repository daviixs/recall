import { Hono } from "hono";
import { z } from "zod";
import {
  assertNotLimited,
  clearKey,
  clientIp,
  rateLimit,
  recordFailure,
} from "../auth/rate-limit.js";
import { issueTokens, revokeRefresh, rotateRefresh } from "../auth/tokens.js";
import {
  createUser,
  deleteUser,
  findPasswordHashById,
  findUserByEmail,
  findUserById,
  normalizeEmail,
} from "../auth/users-repo.js";
import { AppError, type AppEnv, unauthorized } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { dummyPasswordCheck, hashPassword, verifyPassword } from "../security/crypto.js";
import { recordEvent } from "../services/app-events.js";

const CREDENTIAL_MAX_FAILURES = 5;
const CREDENTIAL_WINDOW_MS = 15 * 60 * 1000;
const REFRESH_MAX_PER_WINDOW = 30;
const REFRESH_WINDOW_MS = 60 * 1000;
// Teto de custo (scrypt) por IP, contando toda chamada, além do limite de falhas.
const CREDENTIAL_CALLS_PER_MINUTE = 20;
const CREDENTIAL_CALLS_WINDOW_MS = 60 * 1000;

const emailField = z.string().trim().toLowerCase().max(254).pipe(z.email());
const senhaField = z.string().min(8).max(128);

const credentialsSchema = z.object({ email: emailField, senha: senhaField });
const refreshSchema = z.object({ refreshToken: z.string().min(1).max(512) });
// Na exclusão só conferimos a senha atual: sem regra de tamanho além do teto.
const deleteAccountSchema = z.object({ senha: z.string().min(1).max(128) });

function invalidCredentials(): AppError {
  return unauthorized("credenciais_invalidas", "E-mail ou senha incorretos.");
}

function sessionGone(): AppError {
  return unauthorized("token_invalido", "Entre na sua conta para continuar.");
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/registrar", validate("json", credentialsSchema), async (c) => {
  const { email, senha } = c.req.valid("json");
  const ip = clientIp(c);
  const limitKey = `registrar:${normalizeEmail(email)}|${ip}`;
  assertNotLimited(limitKey, CREDENTIAL_MAX_FAILURES);
  rateLimit(`registrar-ip:${ip}`, CREDENTIAL_CALLS_PER_MINUTE, CREDENTIAL_CALLS_WINDOW_MS);

  const passwordHash = await hashPassword(senha);
  let user;
  try {
    user = createUser(email, passwordHash);
  } catch (err) {
    if (err instanceof AppError && err.status === 409) {
      recordFailure(limitKey, CREDENTIAL_WINDOW_MS);
    }
    throw err;
  }

  const tokens = await issueTokens(user.id);
  recordEvent({ type: "register", userId: user.id });
  return c.json({ user, ...tokens }, 201);
});

authRoutes.post("/login", validate("json", credentialsSchema), async (c) => {
  const { email, senha } = c.req.valid("json");
  const ip = clientIp(c);
  const limitKey = `login:${normalizeEmail(email)}|${ip}`;
  assertNotLimited(limitKey, CREDENTIAL_MAX_FAILURES);
  rateLimit(`login-ip:${ip}`, CREDENTIAL_CALLS_PER_MINUTE, CREDENTIAL_CALLS_WINDOW_MS);

  const found = findUserByEmail(email);
  if (!found) {
    await dummyPasswordCheck();
    recordFailure(limitKey, CREDENTIAL_WINDOW_MS);
    throw invalidCredentials();
  }
  if (!(await verifyPassword(senha, found.passwordHash))) {
    recordFailure(limitKey, CREDENTIAL_WINDOW_MS);
    throw invalidCredentials();
  }

  clearKey(limitKey);
  const tokens = await issueTokens(found.id);
  recordEvent({ type: "login", userId: found.id });
  return c.json({ user: { id: found.id, email: found.email }, ...tokens });
});

authRoutes.post("/refresh", validate("json", refreshSchema), async (c) => {
  rateLimit(`refresh:${clientIp(c)}`, REFRESH_MAX_PER_WINDOW, REFRESH_WINDOW_MS);
  const { refreshToken } = c.req.valid("json");
  const { accessToken, refreshToken: next, expiresIn } = await rotateRefresh(refreshToken);
  return c.json({ accessToken, refreshToken: next, expiresIn });
});

authRoutes.post("/logout", validate("json", refreshSchema), (c) => {
  revokeRefresh(c.req.valid("json").refreshToken);
  return c.body(null, 204);
});

authRoutes.get("/me", (c) => {
  const user = findUserById(c.get("userId"));
  if (!user) throw sessionGone();
  return c.json({ user });
});

authRoutes.delete("/conta", validate("json", deleteAccountSchema), async (c) => {
  const userId = c.get("userId");
  const limitKey = `conta:${userId}|${clientIp(c)}`;
  assertNotLimited(limitKey, CREDENTIAL_MAX_FAILURES);

  const passwordHash = findPasswordHashById(userId);
  if (!passwordHash) throw sessionGone();
  if (!(await verifyPassword(c.req.valid("json").senha, passwordHash))) {
    recordFailure(limitKey, CREDENTIAL_WINDOW_MS);
    throw invalidCredentials();
  }

  deleteUser(userId);
  clearKey(limitKey);
  return c.body(null, 204);
});

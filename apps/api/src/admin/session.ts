import { createHmac, timingSafeEqual } from "node:crypto";
import { jwtSecret } from "../security/env.js";

const COOKIE_NAME = "admin_session";
const TTL_MS = 12 * 60 * 60 * 1000; // 12h

export function adminCookieName(): string {
  return COOKIE_NAME;
}

function sign(payload: string): string {
  return createHmac("sha256", jwtSecret()).update(payload).digest("base64url");
}

export function issueAdminSessionToken(now = Date.now()): string {
  const exp = now + TTL_MS;
  const payload = `admin.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyAdminSessionToken(
  token: string | undefined,
  now = Date.now(),
): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [role, expRaw, sig] = parts;
  if (role !== "admin" || !expRaw || !sig) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < now) return false;
  const payload = `${role}.${expRaw}`;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function adminSessionCookieOptions(secure: boolean): {
  httpOnly: boolean;
  path: string;
  sameSite: "Lax";
  secure: boolean;
  maxAge: number;
} {
  return {
    httpOnly: true,
    path: "/adminsysdavi",
    sameSite: "Lax",
    secure,
    maxAge: Math.floor(TTL_MS / 1000),
  };
}

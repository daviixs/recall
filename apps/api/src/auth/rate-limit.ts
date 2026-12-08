import type { Context } from "hono";
import { tooMany } from "../http/errors.js";

/**
 * Rate limit em memória (janela fixa por chave). É controle, não dado:
 * reiniciar a API zera os contadores.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function liveBucket(key: string, now: number): Bucket | undefined {
  const bucket = buckets.get(key);
  if (bucket && bucket.resetAt <= now) {
    buckets.delete(key);
    return undefined;
  }
  return bucket;
}

function bump(key: string, windowMs: number, now: number): Bucket {
  const bucket = liveBucket(key, now) ?? { count: 0, resetAt: now + windowMs };
  bucket.count += 1;
  buckets.set(key, bucket);
  return bucket;
}

/** Lança 429 se a chave já atingiu `max` na janela. Não conta nada. */
export function assertNotLimited(key: string, max: number): void {
  const now = Date.now();
  const bucket = liveBucket(key, now);
  if (bucket && bucket.count >= max) throw tooMany((bucket.resetAt - now) / 1000);
}

/** Conta uma falha (ex.: credencial errada) na janela da chave. */
export function recordFailure(key: string, windowMs: number): void {
  bump(key, windowMs, Date.now());
}

/** Zera a chave (ex.: login certo). */
export function clearKey(key: string): void {
  buckets.delete(key);
}

/** Conta toda chamada: a partir da `max + 1`ª na janela lança 429. */
export function rateLimit(key: string, max: number, windowMs: number): void {
  assertNotLimited(key, max);
  bump(key, windowMs, Date.now());
}

/** Limpa todos os contadores (testes). */
export function resetRateLimits(): void {
  buckets.clear();
}

/** Primeiro IP de `x-forwarded-for`, ou `"local"`. */
export function clientIp(c: Context): string {
  const first = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "local";
}

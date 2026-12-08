import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { tooMany } from "../http/errors.js";

/**
 * Rate limit em memória (janela fixa por chave). É controle, não dado:
 * reiniciar a API zera os contadores.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/** Teto de chaves em memória; acima dele as mais antigas saem primeiro. */
export const MAX_BUCKETS = 50_000;
const SWEEP_INTERVAL_MS = 60_000;

function sweepExpired(now = Date.now()): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

setInterval(() => sweepExpired(), SWEEP_INTERVAL_MS).unref();

/** O Map guarda ordem de inserção: as primeiras chaves são as mais antigas. */
function enforceCap(): void {
  if (buckets.size <= MAX_BUCKETS) return;
  sweepExpired();
  for (const key of buckets.keys()) {
    if (buckets.size <= MAX_BUCKETS) break;
    buckets.delete(key);
  }
}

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
  if (!buckets.has(key)) {
    buckets.set(key, bucket);
    enforceCap();
  }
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

/** Quantos proxies confiáveis anexam ao `x-forwarded-for` (env `TRUSTED_PROXY_HOPS`, padrão 1). */
function trustedProxyHops(): number | null {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return 1;
  if (!/^\d+$/.test(raw)) return null;
  const hops = Number(raw);
  return hops >= 1 ? hops : null;
}

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address || undefined;
  } catch {
    return undefined; // ex.: testes via app.request, sem socket
  }
}

/**
 * IP do cliente para rate limit. Os primeiros valores do `x-forwarded-for` vêm do
 * próprio cliente (falsificáveis); usamos o que o proxy confiável anexou:
 * posição `len - TRUSTED_PROXY_HOPS` (padrão: o último). Sem header ou hops
 * inválido → endereço do socket; sem socket → `"local"`.
 */
export function clientIp(c: Context): string {
  const hops = trustedProxyHops();
  const header = c.req.header("x-forwarded-for");
  if (header && hops !== null) {
    const parts = header.split(",").map((part) => part.trim());
    const candidate = parts[parts.length - hops];
    if (candidate) return candidate;
  }
  return socketAddress(c) ?? "local";
}

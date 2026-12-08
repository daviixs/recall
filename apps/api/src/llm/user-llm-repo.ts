import { getDb } from "../db/client.js";
import { badRequest } from "../http/errors.js";
import { CryptoError, decrypt, encrypt } from "../security/crypto.js";
import { PROVIDER_CATALOG } from "./catalog.js";
import type { LlmProviderId } from "./types.js";

export type UserLlm = {
  provider: LlmProviderId;
  models: Record<string, string>;
  keys: Partial<Record<LlmProviderId, string>>;
};

type UserLlmRow = {
  provider: string;
  models_json: string;
  api_keys_enc: string;
};

const DEFAULT_PROVIDER: LlmProviderId = "openrouter";

function readRow(userId: string): UserLlmRow | undefined {
  return getDb()
    .prepare("SELECT provider, models_json, api_keys_enc FROM user_llm WHERE user_id = ?")
    .get(userId) as UserLlmRow | undefined;
}

/** A linha só nasce na primeira escrita (provider, modelo ou key). */
function ensureRow(userId: string): void {
  getDb()
    .prepare("INSERT INTO user_llm (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING")
    .run(userId);
}

function parseProvider(raw: string | undefined): LlmProviderId {
  return raw && PROVIDER_CATALOG[raw] ? (raw as LlmProviderId) : DEFAULT_PROVIDER;
}

function parseModels(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [id, model] of Object.entries(parsed)) {
      if (typeof model === "string" && model) out[id] = model;
    }
    return out;
  } catch {
    return {};
  }
}

function parseKeys(enc: string | undefined): Partial<Record<LlmProviderId, string>> {
  if (!enc) return {};
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(decrypt(enc)) as Record<string, unknown>;
  } catch (err) {
    if (!(err instanceof CryptoError) && !(err instanceof SyntaxError)) throw err;
    // Key ilegível (chave de cifra trocada / dado corrompido): vira "sem key";
    // a UI mostra "não configurado" e o usuário reconecta (o que sobrescreve).
    console.warn("[llm] keys de IA do usuário ilegíveis; tratando como sem key");
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: Partial<Record<LlmProviderId, string>> = {};
  for (const [id, key] of Object.entries(parsed)) {
    if (typeof key === "string" && key && PROVIDER_CATALOG[id]) {
      out[id as LlmProviderId] = key;
    }
  }
  return out;
}

function writeKeys(userId: string, keys: Partial<Record<LlmProviderId, string>>): void {
  const enc = Object.keys(keys).length > 0 ? encrypt(JSON.stringify(keys)) : "";
  getDb()
    .prepare("UPDATE user_llm SET api_keys_enc = ? WHERE user_id = ?")
    .run(enc, userId);
}

/** `true` se o usuário já gravou alguma escolha de IA. */
export function hasUserLlm(userId: string): boolean {
  return readRow(userId) !== undefined;
}

/** Sem linha → OpenRouter, sem modelo escolhido e sem keys. */
export function getUserLlm(userId: string): UserLlm {
  const row = readRow(userId);
  return {
    provider: parseProvider(row?.provider),
    models: parseModels(row?.models_json),
    keys: parseKeys(row?.api_keys_enc),
  };
}

export function setUserProvider(userId: string, provider: LlmProviderId): void {
  ensureRow(userId);
  getDb().prepare("UPDATE user_llm SET provider = ? WHERE user_id = ?").run(provider, userId);
}

/** `model` vazio/null volta ao default do catálogo. */
export function setUserModel(
  userId: string,
  provider: LlmProviderId,
  model: string | null,
): void {
  ensureRow(userId);
  const models = parseModels(readRow(userId)?.models_json);
  const trimmed = model?.trim();
  if (trimmed) models[provider] = trimmed;
  else delete models[provider];
  getDb()
    .prepare("UPDATE user_llm SET models_json = ? WHERE user_id = ?")
    .run(JSON.stringify(models), userId);
}

/** Grava a key cifrada (`encrypt(JSON {provider: key})`). */
export function setUserKey(userId: string, provider: LlmProviderId, key: string): void {
  if (provider === "mock") {
    throw badRequest("mock_sem_chave", "O provider de teste não usa chave.");
  }
  const trimmed = key.trim();
  if (!trimmed) throw badRequest("chave_vazia", "Informe a chave da API.");
  ensureRow(userId);
  const keys = parseKeys(readRow(userId)?.api_keys_enc);
  keys[provider] = trimmed;
  writeKeys(userId, keys);
}

export function clearUserKey(userId: string, provider: LlmProviderId): void {
  const row = readRow(userId);
  if (!row) return;
  const keys = parseKeys(row.api_keys_enc);
  delete keys[provider];
  writeKeys(userId, keys);
}

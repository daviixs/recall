import type { LlmProviderId } from "./types.js";

const PROVIDER_IDS: LlmProviderId[] = [
  "mock",
  "openrouter",
  "openai",
  "anthropic",
  "google",
  "groq",
  "deepseek",
  "mistral",
  "opencode",
];

export type LlmRuntimeConfig = {
  /** Provider ativo. Default de produto: openrouter (cai em mock sem key). */
  provider: LlmProviderId;
  /** Override de modelo (senão usa o default do adapter). */
  model: string | undefined;
  /** Override de base URL. */
  baseUrl: string | undefined;
  /** Keys por provider (env ou do usuário, conforme quem monta). */
  apiKeys: Partial<Record<LlmProviderId, string>>;
  /** Site URL opcional (OpenRouter ranking). */
  openRouterReferer: string | undefined;
  openRouterTitle: string | undefined;
};

function readKey(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function parseProvider(raw: string | undefined): LlmProviderId {
  const value = (raw ?? "openrouter").trim().toLowerCase() as LlmProviderId;
  if (PROVIDER_IDS.includes(value)) return value;
  return "openrouter";
}

function envApiKeys(): Partial<Record<LlmProviderId, string>> {
  return {
    openrouter: readKey("OPENROUTER_API_KEY", "LLM_API_KEY"),
    openai: readKey("OPENAI_API_KEY"),
    anthropic: readKey("ANTHROPIC_API_KEY"),
    google: readKey("GOOGLE_API_KEY", "GEMINI_API_KEY"),
    groq: readKey("GROQ_API_KEY"),
    deepseek: readKey("DEEPSEEK_API_KEY"),
    mistral: readKey("MISTRAL_API_KEY"),
    opencode: readKey("OPENCODE_API_KEY"),
  };
}

/**
 * Config do `.env` (fallback de dev/teste). Em produção o registry ignora
 * provider/modelo/keys daqui e usa só o que o usuário gravou.
 */
export function loadLlmConfig(): LlmRuntimeConfig {
  const apiKeys = envApiKeys();

  return {
    provider: parseProvider(process.env.LLM_PROVIDER),
    model: process.env.LLM_MODEL?.trim() || undefined,
    baseUrl: process.env.LLM_BASE_URL?.trim() || undefined,
    apiKeys,
    openRouterReferer: process.env.OPENROUTER_HTTP_REFERER?.trim() || undefined,
    openRouterTitle:
      process.env.OPENROUTER_APP_TITLE?.trim() || "ReCall",
  };
}

/**
 * `.env`/mock como fallback de IA só em dev e teste (fail-closed: qualquer outro
 * `NODE_ENV`, inclusive ausente, é tratado como produção).
 */
export function allowsEnvLlmFallback(): boolean {
  const env = process.env.NODE_ENV;
  return env === "development" || env === "test";
}

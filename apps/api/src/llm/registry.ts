import { badRequest } from "../http/errors.js";
import { AnthropicProvider } from "./adapters/anthropic.js";
import { MockLlmProvider } from "./adapters/mock.js";
import { OpenAiCompatibleProvider } from "./adapters/openai-compat-provider.js";
import { PROVIDER_CATALOG } from "./catalog.js";
import {
  allowsEnvLlmFallback,
  loadLlmConfig,
  type LlmRuntimeConfig,
} from "./config.js";
import type { LlmProvider, LlmProviderId, LlmProviderInfo } from "./types.js";
import { getUserLlm, hasUserLlm, type UserLlm } from "./user-llm-repo.js";

export type LlmKeySource = "user" | "env" | "none";

/**
 * Tudo que define a IA de um usuário numa requisição (nada fica em memória).
 * `env` só existe fora de produção (fallback de dev/teste).
 */
type UserLlmContext = {
  active: LlmProviderId;
  user: UserLlm;
  env: LlmRuntimeConfig | null;
};

function loadContext(userId: string): UserLlmContext {
  const user = getUserLlm(userId);
  const env = allowsEnvLlmFallback() ? loadLlmConfig() : null;
  // Fora de produção, usuário que nunca escolheu nada segue o LLM_PROVIDER do .env.
  const active = env && !hasUserLlm(userId) ? env.provider : user.provider;
  return { active, user, env };
}

function keySource(ctx: UserLlmContext, id: LlmProviderId): LlmKeySource {
  if (id === "mock") return "none";
  if (ctx.user.keys[id]) return "user";
  if (ctx.env?.apiKeys[id]) return "env";
  return "none";
}

/** Mock só conta como configurado fora de produção. */
function isConfigured(ctx: UserLlmContext, id: LlmProviderId): boolean {
  if (id === "mock") return ctx.env !== null;
  return keySource(ctx, id) !== "none";
}

/** Modelo efetivo: escolha do usuário > LLM_MODEL (dev, só p/ provider do env) > default do catálogo. */
function modelFor(ctx: UserLlmContext, id: LlmProviderId): string {
  return (
    ctx.user.models[id] ??
    (ctx.env && id === ctx.env.provider ? ctx.env.model : undefined) ??
    PROVIDER_CATALOG[id]?.defaultModel ??
    ""
  );
}

export function listProviders(): LlmProviderInfo[] {
  return Object.values(PROVIDER_CATALOG);
}

function iaNaoConfigurada() {
  return badRequest(
    "ia_nao_configurada",
    "Conecte uma IA nos Ajustes para gerar e corrigir perguntas.",
  );
}

/**
 * Resolve o adapter do usuário.
 * Produção: sem key do usuário para o provider ativo → 400 `ia_nao_configurada`
 * (sem key do `.env` nem mock). Dev/teste: cai na key do `.env` e, sem key, no mock.
 */
export function resolveLlmProvider(userId: string): LlmProvider {
  const ctx = loadContext(userId);
  const requested = ctx.active;

  if (!isConfigured(ctx, requested)) {
    if (!ctx.env) throw iaNaoConfigurada();
    console.warn(
      `[llm] provider=${requested} sem API key → usando mock. Defina ${PROVIDER_CATALOG[requested]?.envKey}.`,
    );
    return new MockLlmProvider();
  }
  if (requested === "mock") return new MockLlmProvider();

  const apiKey = ctx.user.keys[requested] ?? ctx.env?.apiKeys[requested];
  const config: LlmRuntimeConfig = {
    provider: requested,
    model: modelFor(ctx, requested),
    // LLM_BASE_URL (dev) vale só para o provider do .env, como o LLM_MODEL.
    baseUrl: ctx.env && requested === ctx.env.provider ? ctx.env.baseUrl : undefined,
    apiKeys: { [requested]: apiKey },
    openRouterReferer: process.env.OPENROUTER_HTTP_REFERER?.trim() || undefined,
    openRouterTitle: process.env.OPENROUTER_APP_TITLE?.trim() || "ReCall",
  };

  if (requested === "anthropic") {
    return new AnthropicProvider(config);
  }

  const info = PROVIDER_CATALOG[requested];
  if (!info?.openaiCompatible) {
    throw new Error(`provider_not_wired: ${requested}`);
  }

  const extraHeaders =
    requested === "openrouter"
      ? {
          ...(config.openRouterReferer
            ? { "HTTP-Referer": config.openRouterReferer }
            : {}),
          "X-Title": config.openRouterTitle ?? "ReCall",
        }
      : undefined;

  return new OpenAiCompatibleProvider({ info, config, extraHeaders });
}

/** Key do usuário (ou do `.env` fora de produção) para listar modelos. Nunca sai na resposta. */
export function resolveApiKey(userId: string, id: LlmProviderId): string | undefined {
  const ctx = loadContext(userId);
  return ctx.user.keys[id] ?? ctx.env?.apiKeys[id];
}

/** Status da IA do usuário. Nunca ecoa a key. */
export function getLlmStatus(userId: string) {
  const ctx = loadContext(userId);
  const active = ctx.active;
  return {
    active,
    fallbackToMock: ctx.env !== null && active !== "mock" && !isConfigured(ctx, active),
    defaultProductProvider: "openrouter" as const,
    model: modelFor(ctx, active) || null,
    providers: listProviders().map((p) => ({
      ...p,
      configured: isConfigured(ctx, p.id),
      selected: p.id === active,
      model: modelFor(ctx, p.id),
      keySource: keySource(ctx, p.id),
    })),
  };
}

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { PROVIDER_CATALOG } from "../llm/catalog.js";
import { loadLlmConfig } from "../llm/config.js";
import { connectProvider } from "../llm/connect.js";
import {
  getLlmStatus,
  listProviders,
  setActiveProvider,
  setProviderModel,
} from "../llm/registry.js";
import {
  clearRuntimeApiKey,
  setRuntimeApiKey,
} from "../llm/runtime-keys.js";
import type { LlmProviderId } from "../llm/types.js";

export const llmRoutes = new Hono();

const providerIds = [
  "mock",
  "openrouter",
  "openai",
  "anthropic",
  "google",
  "groq",
  "deepseek",
  "mistral",
  "opencode",
] as const;

const keyBodySchema = z.object({
  provider: z.enum(providerIds),
  apiKey: z.string().min(1),
});

const clearKeyBodySchema = z.object({
  provider: z.enum(providerIds),
});

/** Lista providers + qual está ativo / com key (sem ecoar a key). */
llmRoutes.get("/providers", (c) => c.json(getLlmStatus()));

llmRoutes.get("/catalog", (c) => c.json({ providers: listProviders() }));

/** Troca provider em runtime (MVP em memória). */
llmRoutes.post(
  "/provider",
  zValidator(
    "json",
    z.object({
      provider: z.enum(providerIds),
    }),
  ),
  (c) => {
    const { provider } = c.req.valid("json");
    setActiveProvider(provider as LlmProviderId);
    return c.json(getLlmStatus());
  },
);

/**
 * Injecta API key só em RAM (vinda do Keychain do Mac).
 * Nunca grava em .env / disco / logs.
 */
llmRoutes.post("/keys", zValidator("json", keyBodySchema), (c) => {
  const { provider, apiKey } = c.req.valid("json");
  try {
    setRuntimeApiKey(provider as LlmProviderId, apiKey);
    return c.json(getLlmStatus());
  } catch (err) {
    const message = err instanceof Error ? err.message : "key_error";
    return c.json({ error: message }, 400);
  }
});

/** Remove override em RAM (Keychain no Mac é limpo pelo cliente). */
llmRoutes.delete("/keys", zValidator("json", clearKeyBodySchema), (c) => {
  const { provider } = c.req.valid("json");
  try {
    clearRuntimeApiKey(provider as LlmProviderId);
    return c.json(getLlmStatus());
  } catch (err) {
    const message = err instanceof Error ? err.message : "key_error";
    return c.json({ error: message }, 400);
  }
});

/** Troca o modelo de um provider (RAM). `model` vazio/null volta ao default. */
llmRoutes.post(
  "/model",
  zValidator(
    "json",
    z.object({
      provider: z.enum(providerIds),
      model: z.string().max(200).nullable(),
    }),
  ),
  (c) => {
    const { provider, model } = c.req.valid("json");
    setProviderModel(provider as LlmProviderId, model);
    return c.json(getLlmStatus());
  },
);

type RemoteModel = {
  id: string;
  name?: string;
  recommended_api?: string;
};

/** Modelos disponíveis no provider (proxy de GET {baseUrl}/models). */
llmRoutes.get(
  "/models",
  zValidator("query", z.object({ provider: z.enum(providerIds) })),
  async (c) => {
    const { provider } = c.req.valid("query");
    const info = PROVIDER_CATALOG[provider as LlmProviderId];
    if (!info?.openaiCompatible) {
      return c.json({ provider, models: [] });
    }
    const config = loadLlmConfig();
    const key = config.apiKeys[provider as LlmProviderId];
    const base = (info.defaultBaseUrl).replace(/\/$/, "");
    try {
      const res = await fetch(`${base}/models`, {
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        return c.json({ error: `models_http_${res.status}` }, 502);
      }
      const body = (await res.json()) as { data?: RemoteModel[] };
      const models = (body.data ?? [])
        // OpenCode Zen: só chat-completions (o adapter é OpenAI-compatible).
        .filter((m) =>
          provider === "opencode"
            ? m.recommended_api === "chat-completions"
            : true,
        )
        .map((m) => ({ id: m.id, name: m.name ?? m.id }))
        .sort((a, b) => a.id.localeCompare(b.id));
      return c.json({ provider, models });
    } catch (err) {
      const message = err instanceof Error ? err.message : "models_error";
      return c.json({ error: message }, 502);
    }
  },
);

/**
 * Fluxo dos Ajustes: valida a key no provider, guarda em RAM, ativa o provider
 * e devolve os modelos. Falha → `ok: false` + motivo legível.
 */
llmRoutes.post("/connect", zValidator("json", keyBodySchema), async (c) => {
  const { provider, apiKey } = c.req.valid("json");
  const result = await connectProvider(provider as LlmProviderId, apiKey);
  if (!result.ok) {
    return c.json({ ok: false, reason: result.reason, models: [] });
  }
  setRuntimeApiKey(provider as LlmProviderId, apiKey);
  setActiveProvider(provider as LlmProviderId);
  return c.json({ ok: true, reason: null, models: result.models, status: getLlmStatus() });
});

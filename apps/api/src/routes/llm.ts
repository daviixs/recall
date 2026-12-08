import { Hono } from "hono";
import { z } from "zod";
import { type AppEnv, upstreamFailed } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { PROVIDER_CATALOG } from "../llm/catalog.js";
import { connectProvider } from "../llm/connect.js";
import { describeLlmError } from "../llm/llm-error.js";
import { rateLimit } from "../auth/rate-limit.js";
import { getLlmStatus, listProviders, resolveApiKey } from "../llm/registry.js";
import type { LlmProviderId } from "../llm/types.js";
import {
  clearUserKey,
  setUserKey,
  setUserModel,
  setUserProvider,
} from "../llm/user-llm-repo.js";

/** IA por usuário: provider, modelo e key (cifrada) ficam em `user_llm`. */
export const llmRoutes = new Hono<AppEnv>();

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

const CONNECT_MAX_PER_WINDOW = 10;
const CONNECT_WINDOW_MS = 60_000;

const keyBodySchema = z.object({
  provider: z.enum(providerIds),
  apiKey: z.string().min(1),
});

const clearKeyBodySchema = z.object({
  provider: z.enum(providerIds),
});

/** Lista providers + qual está ativo / com key (sem ecoar a key). */
llmRoutes.get("/providers", (c) => c.json(getLlmStatus(c.get("userId"))));

llmRoutes.get("/catalog", (c) => c.json({ providers: listProviders() }));

/** Troca o provider ativo do usuário. */
llmRoutes.post(
  "/provider",
  validate(
    "json",
    z.object({
      provider: z.enum(providerIds),
    }),
  ),
  (c) => {
    const { provider } = c.req.valid("json");
    const userId = c.get("userId");
    setUserProvider(userId, provider as LlmProviderId);
    return c.json(getLlmStatus(userId));
  },
);

/** Grava a key do usuário cifrada (AES-256-GCM). Nunca volta na resposta nem no log. */
llmRoutes.post("/keys", validate("json", keyBodySchema), (c) => {
  const { provider, apiKey } = c.req.valid("json");
  const userId = c.get("userId");
  setUserKey(userId, provider as LlmProviderId, apiKey);
  return c.json(getLlmStatus(userId));
});

/** Remove a key do usuário para esse provider. */
llmRoutes.delete("/keys", validate("json", clearKeyBodySchema), (c) => {
  const { provider } = c.req.valid("json");
  const userId = c.get("userId");
  clearUserKey(userId, provider as LlmProviderId);
  return c.json(getLlmStatus(userId));
});

/** Troca o modelo de um provider do usuário. `model` vazio/null volta ao default. */
llmRoutes.post(
  "/model",
  validate(
    "json",
    z.object({
      provider: z.enum(providerIds),
      model: z.string().max(200).nullable(),
    }),
  ),
  (c) => {
    const { provider, model } = c.req.valid("json");
    const userId = c.get("userId");
    setUserModel(userId, provider as LlmProviderId, model);
    return c.json(getLlmStatus(userId));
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
  validate("query", z.object({ provider: z.enum(providerIds) })),
  async (c) => {
    const { provider } = c.req.valid("query");
    const info = PROVIDER_CATALOG[provider as LlmProviderId];
    if (!info?.openaiCompatible) {
      return c.json({ provider, models: [] });
    }
    const key = resolveApiKey(c.get("userId"), provider as LlmProviderId);
    const base = (info.defaultBaseUrl).replace(/\/$/, "");
    let body: { data?: RemoteModel[] };
    try {
      const res = await fetch(`${base}/models`, {
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`models_http_${res.status}`);
      body = (await res.json()) as { data?: RemoteModel[] };
    } catch (err) {
      console.error(
        `[llm] listar modelos falhou provider=${provider} ${describeLlmError(err)} requestId=${c.get("requestId")}`,
      );
      throw upstreamFailed(
        "modelos_indisponiveis",
        "Não consegui listar os modelos desse provider. Tente de novo em instantes.",
      );
    }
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
  },
);

/**
 * Fluxo dos Ajustes: valida a key no provider, grava cifrada, ativa o provider
 * e devolve os modelos. Falha → `ok: false` + motivo legível.
 */
llmRoutes.post("/connect", validate("json", keyBodySchema), async (c) => {
  // Cada chamada bate no provider com a key: 10/min por usuário.
  rateLimit(`connect:${c.get("userId")}`, CONNECT_MAX_PER_WINDOW, CONNECT_WINDOW_MS);
  const { provider, apiKey } = c.req.valid("json");
  const result = await connectProvider(provider as LlmProviderId, apiKey);
  if (!result.ok) {
    return c.json({ ok: false, reason: result.reason, models: [] });
  }
  const userId = c.get("userId");
  setUserKey(userId, provider as LlmProviderId, apiKey);
  setUserProvider(userId, provider as LlmProviderId);
  return c.json({ ok: true, reason: null, models: result.models, status: getLlmStatus(userId) });
});

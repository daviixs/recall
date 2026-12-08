import { AnthropicProvider } from "./adapters/anthropic.js";
import { MockLlmProvider } from "./adapters/mock.js";
import { OpenAiCompatibleProvider } from "./adapters/openai-compat-provider.js";
import { PROVIDER_CATALOG } from "./catalog.js";
import {
  loadEnvApiKeysOnly,
  loadLlmConfig,
  type LlmRuntimeConfig,
} from "./config.js";
import { resolveKeySource } from "./runtime-keys.js";
import type { LlmProvider, LlmProviderId, LlmProviderInfo } from "./types.js";

let overrideProvider: LlmProviderId | undefined;
/** Modelo escolhido no app, por provider (RAM). */
const modelOverrides: Partial<Record<LlmProviderId, string>> = {};

export function setProviderModel(id: LlmProviderId, model: string | null): void {
  if (!PROVIDER_CATALOG[id]) {
    throw new Error(`unknown_provider: ${id}`);
  }
  const trimmed = model?.trim();
  if (trimmed) modelOverrides[id] = trimmed;
  else delete modelOverrides[id];
}

/** Modelo efetivo: escolha do app > LLM_MODEL (só p/ provider do env) > default do catálogo. */
export function resolveModel(
  id: LlmProviderId,
  config: LlmRuntimeConfig = loadLlmConfig(),
): string {
  return (
    modelOverrides[id] ??
    (id === config.provider ? config.model : undefined) ??
    PROVIDER_CATALOG[id]?.defaultModel ??
    ""
  );
}

export function listProviders(): LlmProviderInfo[] {
  return Object.values(PROVIDER_CATALOG);
}

export function setActiveProvider(id: LlmProviderId): void {
  if (!PROVIDER_CATALOG[id]) {
    throw new Error(`unknown_provider: ${id}`);
  }
  overrideProvider = id;
}

export function getActiveProviderId(
  config: LlmRuntimeConfig = loadLlmConfig(),
): LlmProviderId {
  return overrideProvider ?? config.provider;
}

function hasKey(config: LlmRuntimeConfig, id: LlmProviderId): boolean {
  if (id === "mock") return true;
  return Boolean(config.apiKeys[id]);
}

/**
 * Resolve o adapter ativo.
 * Default de produto: OpenRouter. Sem key → Mock (dev seguro).
 */
export function resolveLlmProvider(
  baseConfig: LlmRuntimeConfig = loadLlmConfig(),
): LlmProvider {
  const requested = getActiveProviderId(baseConfig);
  const config: LlmRuntimeConfig = {
    ...baseConfig,
    model: resolveModel(requested, baseConfig),
  };

  if (requested === "mock" || !hasKey(config, requested)) {
    if (requested !== "mock" && !hasKey(config, requested)) {
      console.warn(
        `[llm] provider=${requested} sem API key → usando mock. Defina ${PROVIDER_CATALOG[requested]?.envKey}.`,
      );
    }
    return new MockLlmProvider();
  }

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
          ...(config.openRouterTitle
            ? { "X-Title": config.openRouterTitle }
            : { "X-Title": "ReCall" }),
        }
      : undefined;

  return new OpenAiCompatibleProvider({
    info,
    config,
    extraHeaders,
  });
}

export function getLlmStatus() {
  const config = loadLlmConfig();
  const envKeys = loadEnvApiKeysOnly();
  const active = getActiveProviderId(config);
  return {
    active,
    fallbackToMock: active !== "mock" && !hasKey(config, active),
    defaultProductProvider: "openrouter" as const,
    model: resolveModel(active, config) || null,
    providers: listProviders().map((p) => ({
      ...p,
      configured: hasKey(config, p.id),
      selected: p.id === active,
      model: resolveModel(p.id, config),
      keySource: resolveKeySource(p.id, envKeys),
    })),
  };
}

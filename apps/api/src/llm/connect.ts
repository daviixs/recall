import { PROVIDER_CATALOG } from "./catalog.js";
import type { LlmProviderId } from "./types.js";

export type ProviderModel = { id: string; name: string };

export type ConnectResult =
  | { ok: true; models: ProviderModel[] }
  | { ok: false; reason: string };

const TIMEOUT_MS = 15_000;

type RemoteModel = {
  id: string;
  name?: string;
  display_name?: string;
  recommended_api?: string;
};

/** Traduz o status HTTP do provider num motivo legível para o usuário. */
function reasonForStatus(providerName: string, status: number): string {
  // Gemini responde 400 para key inválida.
  if (status === 400 || status === 401 || status === 403) {
    return `API key inválida ou sem permissão no ${providerName}. Confira se copiou a key inteira.`;
  }
  if (status === 402) {
    return `A conta do ${providerName} está sem créditos. Adicione saldo e tente de novo.`;
  }
  if (status === 429) {
    return `O ${providerName} limitou as requisições agora. Espere alguns segundos e tente de novo.`;
  }
  if (status >= 500) {
    return `O ${providerName} está instável (HTTP ${status}). Tente de novo mais tarde.`;
  }
  return `O ${providerName} recusou a conexão (HTTP ${status}).`;
}

function reasonForError(providerName: string, err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") {
    return `O ${providerName} demorou demais para responder. Tente de novo.`;
  }
  return `Não consegui falar com o ${providerName}. Verifique a internet.`;
}

async function getJson(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = res.ok ? await res.json().catch(() => null) : null;
  return { status: res.status, body };
}

function toModels(
  provider: LlmProviderId,
  body: unknown,
): ProviderModel[] {
  const data = (body as { data?: RemoteModel[] } | null)?.data ?? [];
  return data
    // OpenCode Zen: só modelos chat-completions (o adapter é OpenAI-compatible).
    .filter((m) =>
      provider === "opencode" ? m.recommended_api === "chat-completions" : true,
    )
    .map((m) => {
      // Gemini (OpenAI-compat) devolve "models/gemini-…".
      const id = provider === "google" ? m.id.replace(/^models\//, "") : m.id;
      return { id, name: m.display_name ?? m.name ?? id };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Valida a key direto no provider e devolve os modelos disponíveis.
 * Não guarda nada: quem chama decide se registra a key.
 */
export async function connectProvider(
  provider: LlmProviderId,
  apiKey: string,
): Promise<ConnectResult> {
  const info = PROVIDER_CATALOG[provider];
  if (!info || provider === "mock") {
    return { ok: false, reason: "Provider desconhecido." };
  }
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, reason: "Cole a API key antes de conectar." };
  }
  const base = info.defaultBaseUrl.replace(/\/$/, "");
  const bearer = { Authorization: `Bearer ${key}` };

  try {
    if (provider === "anthropic") {
      const res = await getJson(`${base}/models?limit=100`, {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      });
      if (res.status !== 200) {
        return { ok: false, reason: reasonForStatus(info.name, res.status) };
      }
      return { ok: true, models: toModels(provider, res.body) };
    }

    if (provider === "openrouter") {
      // A lista de modelos é pública; /key é o que valida a key.
      const check = await getJson(`${base}/key`, bearer);
      if (check.status !== 200) {
        return { ok: false, reason: reasonForStatus(info.name, check.status) };
      }
      const list = await getJson(`${base}/models`, bearer);
      if (list.status !== 200) {
        return { ok: false, reason: reasonForStatus(info.name, list.status) };
      }
      return { ok: true, models: toModels(provider, list.body) };
    }

    if (provider === "opencode") {
      // /models é público; uma chamada mínima valida key e saldo.
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { ...bearer, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: info.defaultModel,
          messages: [{ role: "user", content: "ok" }],
          max_tokens: 1,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        return { ok: false, reason: reasonForStatus(info.name, res.status) };
      }
      const list = await getJson(`${base}/models`, bearer);
      if (list.status !== 200) {
        return { ok: false, reason: reasonForStatus(info.name, list.status) };
      }
      return { ok: true, models: toModels(provider, list.body) };
    }

    // OpenAI, Gemini, Groq, DeepSeek, Mistral: /models exige key válida.
    const res = await getJson(`${base}/models`, bearer);
    if (res.status !== 200) {
      return { ok: false, reason: reasonForStatus(info.name, res.status) };
    }
    return { ok: true, models: toModels(provider, res.body) };
  } catch (err) {
    return { ok: false, reason: reasonForError(info.name, err) };
  }
}

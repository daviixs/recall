import assert from "node:assert/strict";
import { after, afterEach, before, describe, test } from "node:test";
import { app } from "../app.js";
import { getDb } from "../db/client.js";
import { LlmHttpError } from "../llm/llm-error.js";
import { chatCompletion } from "../llm/openai-compatible.js";
import { registerUser, setupTestDb } from "../test/helpers.js";

type ErrorBody = { error: { code: string; message: string } };
type ProviderStatus = {
  id: string;
  configured: boolean;
  selected: boolean;
  model: string;
  keySource: "user" | "env" | "none";
};
type LlmStatus = {
  active: string;
  fallbackToMock: boolean;
  model: string | null;
  providers: ProviderStatus[];
};

const ENV_KEYS = [
  "LLM_PROVIDER",
  "LLM_MODEL",
  "LLM_BASE_URL",
  "OPENROUTER_API_KEY",
  "LLM_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "DEEPSEEK_API_KEY",
  "MISTRAL_API_KEY",
  "OPENCODE_API_KEY",
];

const SECRET_KEY = "sk-or-v1-segredo-do-usuario-a";

function call(method: string, path: string, token: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function provider(status: LlmStatus, id: string): ProviderStatus {
  const found = status.providers.find((p) => p.id === id);
  assert.ok(found, `provider ${id} ausente no status`);
  return found;
}

async function status(token: string): Promise<{ raw: string; body: LlmStatus }> {
  const res = await call("GET", "/api/llm/providers", token);
  assert.equal(res.status, 200);
  const raw = await res.text();
  return { raw, body: JSON.parse(raw) as LlmStatus };
}

function keysEnc(userId: string): string | undefined {
  const row = getDb()
    .prepare("SELECT api_keys_enc FROM user_llm WHERE user_id = ?")
    .get(userId) as { api_keys_enc: string } | undefined;
  return row?.api_keys_enc;
}

/**
 * O `/connect` valida a key no provider real via `fetch`. No teste, um fetch
 * falso faz o papel do OpenRouter: `/key` aceita só `SECRET_KEY`, `/models` lista 2.
 */
const realFetch = globalThis.fetch;
function fakeOpenRouter(): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const auth = new Headers(init?.headers).get("Authorization");
    if (url.endsWith("/key")) {
      return new Response("{}", { status: auth === `Bearer ${SECRET_KEY}` ? 200 : 401 });
    }
    if (url.endsWith("/models")) {
      return Response.json({
        data: [
          { id: "openai/gpt-4o-mini", name: "GPT-4o mini" },
          { id: "anthropic/claude-sonnet", name: "Claude Sonnet" },
        ],
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

let cleanup: () => void;
let a: { token: string; userId: string };
let b: { token: string; userId: string };
const savedEnv: Record<string, string | undefined> = {};

before(async () => {
  cleanup = setupTestDb();
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  a = await registerUser();
  b = await registerUser();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.NODE_ENV = "test";
});

after(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  cleanup();
});

describe("IA por usuário", () => {
  test("usuário novo → OpenRouter sem key (teste cai no mock)", async () => {
    const { body } = await status(b.token);
    assert.equal(body.active, "openrouter");
    assert.equal(provider(body, "openrouter").configured, false);
    assert.equal(provider(body, "openrouter").keySource, "none");
    assert.equal(body.fallbackToMock, true);
    assert.equal(keysEnc(b.userId), undefined, "linha só nasce sob demanda");
  });

  test("key inválida no /connect → ok:false e nada gravado", async () => {
    fakeOpenRouter();
    const res = await call("POST", "/api/llm/connect", b.token, {
      provider: "openrouter",
      apiKey: "sk-errada",
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; reason: string | null };
    assert.equal(body.ok, false);
    assert.match(body.reason ?? "", /inválida/);
    assert.equal(keysEnc(b.userId), undefined);
  });

  test("A conecta OpenRouter; B continua sem key; status não ecoa a key", async () => {
    fakeOpenRouter();
    const res = await call("POST", "/api/llm/connect", a.token, {
      provider: "openrouter",
      apiKey: SECRET_KEY,
    });
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes(SECRET_KEY), "connect não pode ecoar a key");
    const body = JSON.parse(raw) as {
      ok: boolean;
      models: Array<{ id: string }>;
      status: LlmStatus;
    };
    assert.equal(body.ok, true);
    assert.equal(body.models.length, 2);
    assert.equal(body.status.active, "openrouter");

    const statusA = await status(a.token);
    assert.ok(!statusA.raw.includes(SECRET_KEY), "status não pode ecoar a key");
    assert.equal(provider(statusA.body, "openrouter").configured, true);
    assert.equal(provider(statusA.body, "openrouter").keySource, "user");
    assert.equal(statusA.body.fallbackToMock, false);

    const statusB = await status(b.token);
    assert.equal(provider(statusB.body, "openrouter").configured, false);
    assert.equal(provider(statusB.body, "openrouter").keySource, "none");
  });

  test("user_llm.api_keys_enc cifrado (v1:) e sem a key em texto puro", () => {
    const enc = keysEnc(a.userId);
    assert.ok(enc?.startsWith("v1:"), `esperava v1:, veio ${enc}`);
    assert.ok(!enc?.includes(SECRET_KEY));
  });

  test("modelo e provider são por usuário", async () => {
    const res = await call("POST", "/api/llm/model", a.token, {
      provider: "openrouter",
      model: "anthropic/claude-sonnet",
    });
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as LlmStatus).model, "anthropic/claude-sonnet");

    const resB = await call("POST", "/api/llm/provider", b.token, { provider: "groq" });
    assert.equal(resB.status, 200);
    assert.equal(((await resB.json()) as LlmStatus).active, "groq");

    const statusA = await status(a.token);
    assert.equal(statusA.body.active, "openrouter");
    assert.equal(statusA.body.model, "anthropic/claude-sonnet");
    const statusB = await status(b.token);
    assert.equal(provider(statusB.body, "openrouter").model, "openai/gpt-4o-mini");
  });

  test("POST /keys grava cifrado; DELETE /keys remove", async () => {
    const put = await call("POST", "/api/llm/keys", b.token, {
      provider: "groq",
      apiKey: "gsk-chave-do-b",
    });
    assert.equal(put.status, 200);
    const afterPut = (await put.json()) as LlmStatus;
    assert.equal(provider(afterPut, "groq").keySource, "user");
    assert.ok(keysEnc(b.userId)?.startsWith("v1:"));

    const del = await call("DELETE", "/api/llm/keys", b.token, { provider: "groq" });
    assert.equal(del.status, 200);
    const afterDel = (await del.json()) as LlmStatus;
    assert.equal(provider(afterDel, "groq").configured, false);
    assert.equal(provider(afterDel, "groq").keySource, "none");
    assert.equal(keysEnc(b.userId), "");

    // A não foi afetado.
    assert.equal(provider((await status(a.token)).body, "openrouter").keySource, "user");
  });

  test("POST /keys com provider mock → 400 tratado", async () => {
    const res = await call("POST", "/api/llm/keys", b.token, {
      provider: "mock",
      apiKey: "qualquer",
    });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as ErrorBody).error.code, "mock_sem_chave");
  });

  test("produção + usuário sem key → gerar pacote 400 ia_nao_configurada (sem .env nem mock)", async () => {
    const c = await registerUser();
    process.env.OPENROUTER_API_KEY = "sk-do-dono-no-env";
    process.env.LLM_PROVIDER = "mock";
    try {
      process.env.NODE_ENV = "production";
      const res = await call("POST", "/api/cards/packs", c.token, {
        dayFolder: "08-12-2026",
        title: "Notas 08-12-2026",
        body: "# crase.md\n\nCrase é a fusão da preposição a com o artigo a.",
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as ErrorBody;
      assert.equal(body.error.code, "ia_nao_configurada");
      assert.match(body.error.message, /Conecte uma IA nos Ajustes/);

      const { body: st } = await status(c.token);
      assert.equal(st.active, "openrouter", "LLM_PROVIDER do .env ignorado em produção");
      assert.equal(provider(st, "openrouter").configured, false);
      assert.equal(provider(st, "openrouter").keySource, "none");
      assert.equal(provider(st, "mock").configured, false);
      assert.equal(st.fallbackToMock, false);

      const cards = (await (await call("GET", "/api/cards", c.token)).json()) as {
        cards: unknown[];
      };
      assert.deepEqual(cards.cards, [], "nada gravado quando a IA não está configurada");
    } finally {
      process.env.NODE_ENV = "test";
      delete process.env.OPENROUTER_API_KEY;
      delete process.env.LLM_PROVIDER;
    }
  });

  test("produção + usuário sem key → responder card 400 ia_nao_configurada", async () => {
    const c = await registerUser();
    process.env.LLM_PROVIDER = "mock";
    try {
      // Card criado em modo teste (mock); depois a API passa a rodar como produção.
      const packRes = await call("POST", "/api/cards/packs", c.token, {
        dayFolder: "08-12-2026",
        title: "Notas 08-12-2026",
        body: "# crase.md\n\nCrase é a fusão da preposição a com o artigo a.",
      });
      assert.equal(packRes.status, 201);
      const pack = (await packRes.json()) as { cards: Array<{ id: string }> };
      const cardId = pack.cards[0]!.id;

      process.env.NODE_ENV = "production";
      const res = await call("POST", `/api/cards/${cardId}/answer`, c.token, {
        answer: "fusão de preposição com artigo",
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as ErrorBody;
      assert.equal(body.error.code, "ia_nao_configurada");
      assert.match(body.error.message, /Conecte uma IA nos Ajustes/);
    } finally {
      process.env.NODE_ENV = "test";
      delete process.env.LLM_PROVIDER;
    }
  });

  test("api_keys_enc ilegível → status 200 com configured:false; reconectar sobrescreve", async () => {
    const d = await registerUser();
    await call("POST", "/api/llm/keys", d.token, { provider: "openrouter", apiKey: "sk-d" });
    getDb()
      .prepare("UPDATE user_llm SET api_keys_enc = ? WHERE user_id = ?")
      .run("v1:lixo:lixo:lixo", d.userId);

    const { body } = await status(d.token);
    assert.equal(provider(body, "openrouter").configured, false);
    assert.equal(provider(body, "openrouter").keySource, "none");

    const put = await call("POST", "/api/llm/keys", d.token, {
      provider: "openrouter",
      apiKey: "sk-d-nova",
    });
    assert.equal(put.status, 200);
    assert.equal(provider((await put.json()) as LlmStatus, "openrouter").keySource, "user");
  });

  test("/connect: 10 por minuto por usuário, a 11ª → 429", async () => {
    fakeOpenRouter();
    const e = await registerUser();
    for (let i = 0; i < 10; i += 1) {
      const res = await call("POST", "/api/llm/connect", e.token, {
        provider: "openrouter",
        apiKey: "sk-errada",
      });
      assert.equal(res.status, 200, `chamada ${i + 1}`);
    }
    const blocked = await call("POST", "/api/llm/connect", e.token, {
      provider: "openrouter",
      apiKey: SECRET_KEY,
    });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get("Retry-After"));
    assert.equal(((await blocked.json()) as ErrorBody).error.code, "muitas_tentativas");
    assert.equal(keysEnc(e.userId), undefined, "bloqueada não grava key");

    // Outro usuário não é afetado.
    const other = await call("POST", "/api/llm/connect", b.token, {
      provider: "openrouter",
      apiKey: "sk-errada",
    });
    assert.equal(other.status, 200);
  });

  test("provider responde 400 ao gerar → 502 geracao_falhou (não vira erro do usuário)", async () => {
    const e = await registerUser();
    await call("POST", "/api/llm/keys", e.token, { provider: "openrouter", apiKey: "sk-e" });
    await call("POST", "/api/llm/provider", e.token, { provider: "openrouter" });
    globalThis.fetch = (async () =>
      new Response('{"error":"modelo invalido"}', { status: 400 })) as typeof fetch;
    const res = await call("POST", "/api/cards/packs", e.token, {
      dayFolder: "08-12-2026",
      title: "Notas 08-12-2026",
      body: "# crase.md\n\nCrase é a fusão da preposição a com o artigo a.",
    });
    assert.equal(res.status, 502);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "geracao_falhou");
  });

  test("erro HTTP do provider não carrega o corpo da resposta", async () => {
    globalThis.fetch = (async () =>
      new Response(`{"error":"echo ${SECRET_KEY} prompt secreto"}`, { status: 500 })) as typeof fetch;
    await assert.rejects(
      () =>
        chatCompletion({
          provider: "openrouter",
          baseUrl: "https://example.invalid/v1",
          apiKey: SECRET_KEY,
          model: "m",
          messages: [{ role: "user", content: "oi" }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof LlmHttpError);
        assert.equal(err.upstreamStatus, 500);
        assert.equal(err.provider, "openrouter");
        assert.equal(err.message, "llm_http_500");
        return true;
      },
    );
  });

  test("GET /api/vault/status → 404 (vault só no Mac)", async () => {
    const res = await call("GET", "/api/vault/status", a.token);
    assert.equal(res.status, 404);
  });
});

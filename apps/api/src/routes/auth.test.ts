import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { sign } from "hono/jwt";
import { app } from "../app.js";
import { resetRateLimits } from "../auth/rate-limit.js";
import { getDb } from "../db/client.js";
import { sha256 } from "../security/crypto.js";
import { jwtSecret } from "../security/env.js";
import { registerUser, setupTestDb, TEST_PASSWORD } from "../test/helpers.js";

type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string> } };
type AuthBody = {
  user: { id: string; email: string };
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function me(token?: string) {
  return app.request("/api/auth/me", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as ErrorBody).error.code;
}

let cleanup: () => void;

before(() => {
  cleanup = setupTestDb();
});

after(() => cleanup());

beforeEach(() => resetRateLimits());

describe("POST /api/auth/registrar", () => {
  test("201 com usuário e tokens; e-mail normalizado", async () => {
    const res = await post("/api/auth/registrar", { email: " Ana@X.com ", senha: TEST_PASSWORD });
    assert.equal(res.status, 201);
    const body = (await res.json()) as AuthBody;
    assert.equal(body.user.email, "ana@x.com");
    assert.ok(body.user.id);
    assert.ok(body.accessToken);
    assert.ok(body.refreshToken);
    assert.equal(body.expiresIn, 900);
    assert.deepEqual(Object.keys(body.user).sort(), ["email", "id"]);
  });

  test("mesmo e-mail com maiúsculas/espaços → 409 email_em_uso", async () => {
    const res = await post("/api/auth/registrar", { email: " ANA@x.com ", senha: TEST_PASSWORD });
    assert.equal(res.status, 409);
    assert.equal(await errorCode(res), "email_em_uso");
  });

  test("senha curta → 400 dados_invalidos com fields.senha", async () => {
    const res = await post("/api/auth/registrar", { email: "curta@x.com", senha: "1234567" });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "dados_invalidos");
    assert.ok(body.error.fields?.senha);
  });

  test("e-mail inválido → 400 com fields.email", async () => {
    const res = await post("/api/auth/registrar", { email: "nao-e-email", senha: TEST_PASSWORD });
    assert.equal(res.status, 400);
    assert.ok(((await res.json()) as ErrorBody).error.fields?.email);
  });
});

describe("POST /api/auth/login", () => {
  test("e-mail em maiúsculas → 200 com o mesmo shape", async () => {
    const res = await post("/api/auth/login", { email: "ANA@X.COM", senha: TEST_PASSWORD });
    assert.equal(res.status, 200);
    const body = (await res.json()) as AuthBody;
    assert.equal(body.user.email, "ana@x.com");
    assert.ok(body.accessToken && body.refreshToken);
    assert.equal(body.expiresIn, 900);
  });

  test("senha errada → 401 credenciais_invalidas", async () => {
    const res = await post("/api/auth/login", { email: "ana@x.com", senha: "senha-errada-1" });
    assert.equal(res.status, 401);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "credenciais_invalidas");
    assert.equal(body.error.message, "E-mail ou senha incorretos.");
  });

  test("e-mail inexistente → mesmo 401", async () => {
    const res = await post("/api/auth/login", { email: "ninguem@x.com", senha: TEST_PASSWORD });
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "credenciais_invalidas");
  });

  test("6º login após 5 falhas → 429 com Retry-After (mesmo com senha certa)", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await post("/api/auth/login", { email: "ana@x.com", senha: "senha-errada-1" });
      assert.equal(res.status, 401);
    }
    const res = await post("/api/auth/login", { email: "ana@x.com", senha: TEST_PASSWORD });
    assert.equal(res.status, 429);
    assert.equal(await errorCode(res), "muitas_tentativas");
    const retry = Number(res.headers.get("Retry-After"));
    assert.ok(retry > 0 && retry <= 15 * 60);

    // Outro IP não herda o bloqueio.
    const other = await post(
      "/api/auth/login",
      { email: "ana@x.com", senha: TEST_PASSWORD },
      { "x-forwarded-for": "10.0.0.9" },
    );
    assert.equal(other.status, 200);
  });

  test("XFF: primeiro valor diferente e último igual → mesmo contador", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await post(
        "/api/auth/login",
        { email: "ana@x.com", senha: "senha-errada-1" },
        { "x-forwarded-for": `6.6.6.${i}, 203.0.113.7` },
      );
      assert.equal(res.status, 401);
    }
    const res = await post(
      "/api/auth/login",
      { email: "ana@x.com", senha: TEST_PASSWORD },
      { "x-forwarded-for": "7.7.7.7, 203.0.113.7" },
    );
    assert.equal(res.status, 429);
  });

  test("21ª chamada de login no minuto pelo mesmo IP → 429 (e-mails diferentes)", async () => {
    const headers = { "x-forwarded-for": "198.51.100.20" };
    for (let i = 0; i < 20; i++) {
      const res = await post("/api/auth/login", { email: `n${i}@x.com`, senha: TEST_PASSWORD }, headers);
      assert.equal(res.status, 401);
    }
    const res = await post("/api/auth/login", { email: "ana@x.com", senha: TEST_PASSWORD }, headers);
    assert.equal(res.status, 429);
    assert.ok(res.headers.get("Retry-After"));
  });
});

describe("GET /api/auth/me e middleware", () => {
  test("sem header → 401", async () => {
    const res = await me();
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "nao_autenticado");
  });

  test("token adulterado → 401 token_invalido", async () => {
    const { token } = await registerUser();
    const tampered = `${token.slice(0, -2)}${token.endsWith("AA") ? "BB" : "AA"}`;
    const res = await me(tampered);
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "token_invalido");
  });

  test("token válido → e-mail certo, sem hash", async () => {
    const { token, userId } = await registerUser("Bia@Teste.dev");
    const res = await me(token);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { user: Record<string, unknown> };
    assert.deepEqual(body.user, { id: userId, email: "bia@teste.dev" });
  });

  test("token com exp no passado → 401 token_invalido", async () => {
    const { userId } = await registerUser();
    const past = Math.floor(Date.now() / 1000) - 3600;
    const expired = await sign({ sub: userId, iat: past - 900, exp: past }, jwtSecret(), "HS256");
    const res = await me(expired);
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "token_invalido");
  });

  test("token sem exp → 401 token_invalido", async () => {
    const { userId } = await registerUser();
    const noExp = await sign({ sub: userId, iat: Math.floor(Date.now() / 1000) }, jwtSecret(), "HS256");
    const res = await me(noExp);
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "token_invalido");
  });

  test("token HS512 com o mesmo segredo → 401 token_invalido", async () => {
    const { userId } = await registerUser();
    const iat = Math.floor(Date.now() / 1000);
    const hs512 = await sign({ sub: userId, iat, exp: iat + 900 }, jwtSecret(), "HS512");
    const res = await me(hs512);
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "token_invalido");
  });

  test("rota de dados sem token → 401; com token → passa", async () => {
    const noToken = await app.request("/api/home");
    assert.equal(noToken.status, 401);
    const { token } = await registerUser();
    const res = await app.request("/api/home", { headers: { Authorization: `Bearer ${token}` } });
    assert.notEqual(res.status, 401);
  });

  test("/health continua público", async () => {
    const res = await app.request("/health");
    assert.equal(res.status, 200);
  });
});

describe("POST /api/auth/refresh e /logout", () => {
  test("rotação: novos tokens; antigo falha; reuso do antigo derruba o novo", async () => {
    const { refreshToken: first } = await registerUser();

    const rotated = await post("/api/auth/refresh", { refreshToken: first });
    assert.equal(rotated.status, 200);
    const body = (await rotated.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["accessToken", "expiresIn", "refreshToken"]);
    const second = body.refreshToken as string;
    assert.notEqual(second, first);
    assert.equal((await me(body.accessToken as string)).status, 200);

    const reused = await post("/api/auth/refresh", { refreshToken: first });
    assert.equal(reused.status, 401);
    assert.equal(await errorCode(reused), "sessao_expirada");

    const afterReuse = await post("/api/auth/refresh", { refreshToken: second });
    assert.equal(afterReuse.status, 401);
  });

  test("refresh expirado → 401 sessao_expirada", async () => {
    const { refreshToken } = await registerUser();
    getDb()
      .prepare("UPDATE sessions SET expires_at = ? WHERE refresh_hash = ?")
      .run(new Date(Date.now() - 1000).toISOString(), sha256(refreshToken));
    const res = await post("/api/auth/refresh", { refreshToken });
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "sessao_expirada");
  });

  test("refresh desconhecido → 401 sessao_expirada", async () => {
    const res = await post("/api/auth/refresh", { refreshToken: "nao-existe" });
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "sessao_expirada");
  });

  test("refresh: 31ª chamada no minuto → 429", async () => {
    for (let i = 0; i < 30; i++) {
      const res = await post("/api/auth/refresh", { refreshToken: "x" }, { "x-forwarded-for": "10.1.1.1" });
      assert.equal(res.status, 401);
    }
    const res = await post("/api/auth/refresh", { refreshToken: "x" }, { "x-forwarded-for": "10.1.1.1" });
    assert.equal(res.status, 429);
    assert.ok(res.headers.get("Retry-After"));
  });

  test("logout → 204, refresh revogado; repetir é idempotente", async () => {
    const { refreshToken } = await registerUser();
    const res = await post("/api/auth/logout", { refreshToken });
    assert.equal(res.status, 204);
    assert.equal((await post("/api/auth/logout", { refreshToken })).status, 204);
    assert.equal((await post("/api/auth/refresh", { refreshToken })).status, 401);
  });
});

describe("DELETE /api/auth/conta", () => {
  function deleteAccount(token: string, senha: string) {
    return app.request("/api/auth/conta", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ senha }),
    });
  }

  test("senha errada → 401 credenciais_invalidas", async () => {
    const { token } = await registerUser();
    const res = await deleteAccount(token, "senha-errada-1");
    assert.equal(res.status, 401);
    assert.equal(await errorCode(res), "credenciais_invalidas");
  });

  test("204 e login depois → 401", async () => {
    const email = "apagar@teste.dev";
    const { token, refreshToken, userId } = await registerUser(email);
    const res = await deleteAccount(token, TEST_PASSWORD);
    assert.equal(res.status, 204);

    const login = await post("/api/auth/login", { email, senha: TEST_PASSWORD });
    assert.equal(login.status, 401);
    assert.equal((await post("/api/auth/refresh", { refreshToken })).status, 401);
    const stale = await me(token);
    assert.equal(stale.status, 401);
    assert.equal(await errorCode(stale), "token_invalido");
    const left = getDb()
      .prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?")
      .get(userId) as { n: number };
    assert.equal(left.n, 0);
  });
});

describe("banco não guarda segredos em claro", () => {
  test("users sem e-mail/senha em texto; refresh_hash ≠ refresh token", async () => {
    const email = "segredo@teste.dev";
    const { refreshToken, userId } = await registerUser(email);
    const db = getDb();

    const users = db.prepare("SELECT * FROM users").all();
    const dump = JSON.stringify(users);
    assert.equal(dump.includes(email), false);
    assert.equal(dump.includes(TEST_PASSWORD), false);

    const sessions = db
      .prepare("SELECT refresh_hash FROM sessions WHERE user_id = ?")
      .all(userId) as Array<{ refresh_hash: string }>;
    assert.equal(sessions.length, 1);
    assert.notEqual(sessions[0]!.refresh_hash, refreshToken);
    assert.equal(JSON.stringify(db.prepare("SELECT * FROM sessions").all()).includes(refreshToken), false);
  });
});

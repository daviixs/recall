import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Hono } from "hono";
import { z } from "zod";
import {
  AppError,
  type AppEnv,
  handleError,
  handleNotFound,
  notFound,
  requestId,
} from "./errors.js";
import { validate } from "./validate.js";

type ErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
  };
};

function buildApp() {
  const app = new Hono<AppEnv>();
  app.use("*", requestId);
  app.get("/boom", () => {
    throw new Error("SQLITE_CONSTRAINT secret");
  });
  app.get("/legacy", () => {
    throw Object.assign(new Error("task_not_found"), { status: 404 });
  });
  app.get("/missing", () => {
    throw notFound("essa tarefa");
  });
  app.post(
    "/itens",
    validate("json", z.object({ titulo: z.string().min(1) })),
    (c) => c.json({ ok: true, titulo: c.req.valid("json").titulo }, 201),
  );
  app.get(
    "/busca",
    validate("query", z.object({ provider: z.enum(["a", "b"]) })),
    (c) => c.json({ provider: c.req.valid("query").provider }),
  );
  app.notFound(handleNotFound);
  app.onError(handleError);
  return app;
}

describe("formato único de erro", () => {
  const app = buildApp();

  test("erro inesperado → 500 genérico sem vazar mensagem", async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const res = await app.request("/boom");
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.ok(!text.includes("SQLITE"));
      assert.ok(!text.includes("secret"));
      const body = JSON.parse(text) as ErrorBody;
      assert.equal(body.error.code, "erro_interno");
      assert.equal(body.error.message, "Algo deu errado. Tente de novo.");
      assert.equal(typeof body.error.requestId, "string");
      assert.equal(res.headers.get("X-Request-Id"), body.error.requestId);
    } finally {
      console.error = original;
    }
  });

  test("validação → 400 dados_invalidos com fields em português", async () => {
    const res = await app.request("/itens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "dados_invalidos");
    assert.equal(body.error.message, "Confira os campos destacados.");
    assert.ok(body.error.fields?.titulo);
    assert.equal(body.error.fields?.titulo, "Campo obrigatório.");
  });

  test("string vazia em campo min(1) → \"Não pode ficar vazio.\"", async () => {
    const res = await app.request("/itens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ titulo: "" }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.fields?.titulo, "Não pode ficar vazio.");
  });

  test("JSON malformado → 400 json_invalido", async () => {
    const res = await app.request("/itens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{nao-json",
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "json_invalido");
    assert.equal(body.error.message, "Corpo da requisição inválido.");
  });

  test("corpo ausente → 400 dados_invalidos (não 500)", async () => {
    const res = await app.request("/itens", { method: "POST" });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "dados_invalidos");
  });

  test("query inválida → 400 dados_invalidos", async () => {
    const res = await app.request("/busca?provider=zzz");
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "dados_invalidos");
    assert.ok(body.error.fields?.provider);
  });

  test("validação ok segue para o handler", async () => {
    const res = await app.request("/itens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ titulo: "Estudar" }),
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { ok: true, titulo: "Estudar" });
  });

  test("AppError → status e formato dela", async () => {
    const res = await app.request("/missing");
    assert.equal(res.status, 404);
    const body = (await res.json()) as ErrorBody;
    assert.deepEqual(body, {
      error: { code: "nao_encontrado", message: "Não encontramos essa tarefa." },
    });
  });

  test("erro legado de serviço ({status}) → traduzido, sem a mensagem crua", async () => {
    const res = await app.request("/legacy");
    assert.equal(res.status, 404);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "tarefa_nao_encontrada");
    assert.ok(!JSON.stringify(body).includes("task_not_found"));
  });

  test("rota inexistente → 404 nao_encontrado", async () => {
    const res = await app.request("/nao-existe");
    assert.equal(res.status, 404);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "nao_encontrado");
    assert.equal(typeof body.error.message, "string");
  });

  test("toda resposta tem X-Request-Id único", async () => {
    const a = await app.request("/nao-existe");
    const b = await app.request("/nao-existe");
    const ida = a.headers.get("X-Request-Id");
    const idb = b.headers.get("X-Request-Id");
    assert.ok(ida && idb);
    assert.notEqual(ida, idb);
  });

  test("AppError guarda status, code e fields", () => {
    const err = new AppError(400, "x", "y", { a: "b" });
    assert.ok(err instanceof Error);
    assert.equal(err.status, 400);
    assert.equal(err.code, "x");
    assert.deepEqual(err.fields, { a: "b" });
  });
});

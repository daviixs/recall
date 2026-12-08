import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app } from "../app.js";
import { getDb } from "../db/client.js";
import type { HomeDashboard, StudyItem } from "../schemas/home.js";
import { registerUser, setupTestDb } from "../test/helpers.js";

type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string> } };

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

let cleanup: () => void;
let a: { token: string; userId: string };
let b: { token: string; userId: string };

before(async () => {
  cleanup = setupTestDb();
  a = await registerUser();
  b = await registerUser();
});

after(() => cleanup());

describe("home e kanban por usuário", () => {
  test("usuário novo → GET /api/home zerado", async () => {
    const res = await call("GET", "/api/home", a.token);
    assert.equal(res.status, 200);
    const body = (await res.json()) as HomeDashboard;
    assert.deepEqual(body.studyItems, []);
    assert.deepEqual(body.planEntries, []);
    assert.equal(body.monthGoal.studiedDays, 0);
    assert.ok(body.monthTitle.length > 0);
    assert.ok(body.calendarDays.length >= 28);
  });

  test("POST /api/home/kanban → 201; B não vê o item de A", async () => {
    const res = await call("POST", "/api/home/kanban", a.token, {
      title: "Crase",
      detail: "Regras gerais",
    });
    assert.equal(res.status, 201);
    const item = (await res.json()) as StudyItem;
    assert.equal(item.title, "Crase");
    assert.equal(item.column, "todo");

    const listA = (await (await call("GET", "/api/home/kanban", a.token)).json()) as {
      items: StudyItem[];
    };
    assert.deepEqual(
      listA.items.map((i) => i.id),
      [item.id],
    );

    const listB = (await (await call("GET", "/api/home/kanban", b.token)).json()) as {
      items: StudyItem[];
    };
    assert.deepEqual(listB.items, []);

    const homeB = (await (await call("GET", "/api/home", b.token)).json()) as HomeDashboard;
    assert.deepEqual(homeB.studyItems, []);
    assert.deepEqual(homeB.planEntries, []);
  });

  test("B faz PATCH/DELETE no item de A → 403 sem_permissao", async () => {
    const created = (await (
      await call("POST", "/api/home/kanban", a.token, { title: "Regência" })
    ).json()) as StudyItem;

    const patch = await call("PATCH", `/api/home/kanban/${created.id}`, b.token, {
      title: "roubado",
    });
    assert.equal(patch.status, 403);
    assert.equal(((await patch.json()) as ErrorBody).error.code, "sem_permissao");

    const del = await call("DELETE", `/api/home/kanban/${created.id}`, b.token);
    assert.equal(del.status, 403);

    const listA = (await (await call("GET", "/api/home/kanban", a.token)).json()) as {
      items: StudyItem[];
    };
    assert.equal(listA.items.find((i) => i.id === created.id)?.title, "Regência");
  });

  test("id inexistente → 404", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const patch = await call("PATCH", `/api/home/kanban/${id}`, a.token, { title: "x" });
    assert.equal(patch.status, 404);
    assert.equal(((await patch.json()) as ErrorBody).error.code, "nao_encontrado");
    const del = await call("DELETE", `/api/home/kanban/${id}`, a.token);
    assert.equal(del.status, 404);
  });

  test("título vazio → 400 com fields", async () => {
    const res = await call("POST", "/api/home/kanban", a.token, { title: "" });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.ok(body.error.fields?.title);
  });

  test("title/detail cifrados no SQLite", async () => {
    const created = (await (
      await call("POST", "/api/home/kanban", a.token, { title: "Segredo", detail: "Detalhe" })
    ).json()) as StudyItem;
    const row = getDb()
      .prepare("SELECT user_id, title, detail FROM study_items WHERE id = ?")
      .get(created.id) as { user_id: string; title: string; detail: string };
    assert.equal(row.user_id, a.userId);
    assert.ok(row.title.startsWith("v1:"));
    assert.ok(row.detail.startsWith("v1:"));
    assert.ok(!row.title.includes("Segredo"));
  });

  test("plano usa o kanban do usuário; done marca o dia no calendário só dele", async () => {
    const created = (await (
      await call("POST", "/api/home/kanban", b.token, { title: "Vírgula" })
    ).json()) as StudyItem;

    let homeB = (await (await call("GET", "/api/home", b.token)).json()) as HomeDashboard;
    assert.ok(homeB.planEntries.some((e) => e.id === created.id));
    assert.equal(homeB.monthGoal.studiedDays, 0);

    const moved = await call("PATCH", `/api/home/kanban/${created.id}`, b.token, {
      column: "done",
    });
    assert.equal(moved.status, 200);

    homeB = (await (await call("GET", "/api/home", b.token)).json()) as HomeDashboard;
    assert.equal(homeB.monthGoal.studiedDays, 1);
    assert.ok(!homeB.planEntries.some((e) => e.id === created.id));

    const homeA = (await (await call("GET", "/api/home", a.token)).json()) as HomeDashboard;
    assert.equal(homeA.monthGoal.studiedDays, 0);
  });

  test("POST /api/home/reset apaga só o kanban do usuário", async () => {
    const before = (await (await call("GET", "/api/home/kanban", a.token)).json()) as {
      items: StudyItem[];
    };
    assert.ok(before.items.length > 0);

    const res = await call("POST", "/api/home/reset", b.token);
    assert.equal(res.status, 200);
    assert.deepEqual(((await res.json()) as HomeDashboard).studyItems, []);

    const afterA = (await (await call("GET", "/api/home/kanban", a.token)).json()) as {
      items: StudyItem[];
    };
    assert.equal(afterA.items.length, before.items.length);
  });
});

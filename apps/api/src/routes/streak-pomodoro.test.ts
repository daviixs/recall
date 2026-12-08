import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { app } from "../app.js";
import { getDb } from "../db/client.js";
import type { StudyItem } from "../schemas/home.js";
import type { PomodoroState } from "../schemas/pomodoro.js";
import type { StreakSummary, StudyGoal } from "../schemas/streak.js";
import { registerUser, setupTestDb } from "../test/helpers.js";

type ErrorBody = { error: { code: string; message: string } };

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

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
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

describe("metas por usuário", () => {
  let goalA: StudyGoal;

  test("usuário novo → metas vazias", async () => {
    const res = await call("GET", "/api/streak", a.token);
    assert.equal(res.status, 200);
    const body = await json<StreakSummary>(res);
    assert.deepEqual(body.goals, []);
    assert.equal(body.activeCount, 0);
  });

  test("criar meta → 201, título cifrado no SQLite, B não vê", async () => {
    const res = await call("POST", "/api/streak/goals", a.token, {
      title: "Ler 30 min",
      detail: "Livro de direito",
    });
    assert.equal(res.status, 201);
    goalA = await json<StudyGoal>(res);
    assert.equal(goalA.title, "Ler 30 min");
    assert.equal(goalA.detail, "Livro de direito");

    const row = getDb()
      .prepare("SELECT title, detail, user_id FROM goals WHERE id = ?")
      .get(goalA.id) as { title: string; detail: string; user_id: string };
    assert.ok(row.title.startsWith("v1:"));
    assert.ok(row.detail.startsWith("v1:"));
    assert.equal(row.user_id, a.userId);

    const listB = await json<StreakSummary>(await call("GET", "/api/streak", b.token));
    assert.deepEqual(listB.goals, []);
    const listA = await json<StreakSummary>(await call("GET", "/api/streak", a.token));
    assert.deepEqual(
      listA.goals.map((g) => g.title),
      ["Ler 30 min"],
    );
  });

  test("A marca o dia → completion com user_id", async () => {
    const res = await call("POST", `/api/streak/goals/${goalA.id}/toggle-today`, a.token);
    assert.equal(res.status, 200);
    const goal = await json<StudyGoal>(res);
    assert.equal(goal.completedToday, true);
    assert.equal(goal.currentStreak, 1);
    const row = getDb()
      .prepare("SELECT user_id FROM goal_completions WHERE goal_id = ?")
      .get(goalA.id) as { user_id: string };
    assert.equal(row.user_id, a.userId);
  });

  test("B marca/edita/arquiva meta de A → 403", async () => {
    for (const [method, path, body] of [
      ["POST", `/api/streak/goals/${goalA.id}/toggle-today`, undefined],
      ["POST", `/api/streak/goals/${goalA.id}/archive`, undefined],
      ["PATCH", `/api/streak/goals/${goalA.id}`, { title: "Roubada" }],
    ] as const) {
      const res = await call(method, path, b.token, body);
      assert.equal(res.status, 403, `${method} ${path}`);
      const err = await json<ErrorBody>(res);
      assert.equal(err.error.code, "sem_permissao");
    }
    const listA = await json<StreakSummary>(await call("GET", "/api/streak", a.token));
    assert.equal(listA.goals[0]?.title, "Ler 30 min");
    assert.equal(listA.goals[0]?.completedToday, true);
  });

  test("meta inexistente → 404", async () => {
    const id = randomUUID();
    for (const [method, path, body] of [
      ["POST", `/api/streak/goals/${id}/toggle-today`, undefined],
      ["POST", `/api/streak/goals/${id}/archive`, undefined],
      ["PATCH", `/api/streak/goals/${id}`, { title: "X" }],
    ] as const) {
      const res = await call(method, path, a.token, body);
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal((await json<ErrorBody>(res)).error.code, "nao_encontrado");
    }
  });

  test("A arquiva a própria meta → some da lista", async () => {
    const res = await call("POST", `/api/streak/goals/${goalA.id}/archive`, a.token);
    assert.equal(res.status, 200);
    assert.equal((await json<StudyGoal>(res)).isArchived, true);
    const listA = await json<StreakSummary>(await call("GET", "/api/streak", a.token));
    assert.deepEqual(listA.goals, []);
  });
});

describe("pomodoro por usuário", () => {
  test("usuário novo → 25:00, 0 sessões, parado", async () => {
    const res = await call("GET", "/api/pomodoro", a.token);
    assert.equal(res.status, 200);
    const state = await json<PomodoroState>(res);
    assert.equal(state.displayTime, "25:00");
    assert.equal(state.completedFocusSessions, 0);
    assert.equal(state.isRunning, false);
    assert.equal(state.phase, "focus");
    assert.deepEqual(state.settings, { focusMinutes: 25, breakMinutes: 5 });
  });

  test("A inicia o timer; B continua parado; timer segue rodando entre requisições", async () => {
    const item = await json<StudyItem>(
      await call("POST", "/api/home/kanban", a.token, { title: "Crase", detail: "" }),
    );
    const sel = await call("POST", "/api/pomodoro/select-task", a.token, { taskId: item.id });
    assert.equal(sel.status, 200);
    const start = await call("POST", "/api/pomodoro/start", a.token);
    assert.equal(start.status, 200);
    assert.equal((await json<PomodoroState>(start)).isRunning, true);

    const again = await json<PomodoroState>(await call("GET", "/api/pomodoro", a.token));
    assert.equal(again.isRunning, true);
    assert.ok(again.endsAt);
    assert.ok(again.remainingSeconds <= 25 * 60 && again.remainingSeconds > 25 * 60 - 5);

    const stateB = await json<PomodoroState>(await call("GET", "/api/pomodoro", b.token));
    assert.equal(stateB.isRunning, false);
    assert.equal(stateB.selectedTaskId, null);
    assert.equal(stateB.displayTime, "25:00");

    // tarefa de A foi para "doing"
    const listA = await json<{ items: StudyItem[] }>(
      await call("GET", "/api/home/kanban", a.token),
    );
    assert.equal(listA.items.find((i) => i.id === item.id)?.column, "doing");
  });

  test("ciclo vencido entre requisições conclui a fase e persiste", async () => {
    getDb()
      .prepare("UPDATE pomodoro SET ends_at_ms = ? WHERE user_id = ?")
      .run(Date.now() - 1000, a.userId);
    const state = await json<PomodoroState>(await call("GET", "/api/pomodoro", a.token));
    assert.equal(state.phase, "shortBreak");
    assert.equal(state.isRunning, false);
    assert.equal(state.completedFocusSessions, 1);
    const row = getDb()
      .prepare("SELECT phase, completed_focus_sessions FROM pomodoro WHERE user_id = ?")
      .get(a.userId) as { phase: string; completed_focus_sessions: number };
    assert.equal(row.phase, "shortBreak");
    assert.equal(row.completed_focus_sessions, 1);
  });

  test("B seleciona tarefa de A → 403; inexistente → 404", async () => {
    const item = await json<StudyItem>(
      await call("POST", "/api/home/kanban", a.token, { title: "Só de A", detail: "" }),
    );
    const res = await call("POST", "/api/pomodoro/select-task", b.token, { taskId: item.id });
    assert.equal(res.status, 403);
    assert.equal((await json<ErrorBody>(res)).error.code, "sem_permissao");

    const missing = await call("POST", "/api/pomodoro/select-task", b.token, {
      taskId: randomUUID(),
    });
    assert.equal(missing.status, 404);
  });

  test("tarefa selecionada apagada → GET e /skip continuam 200 e persistem", async () => {
    const item = await json<StudyItem>(
      await call("POST", "/api/home/kanban", b.token, { title: "Vai sumir", detail: "" }),
    );
    assert.equal(
      (await call("POST", "/api/pomodoro/select-task", b.token, { taskId: item.id })).status,
      200,
    );
    assert.equal((await call("POST", "/api/pomodoro/start", b.token)).status, 200);
    assert.equal((await call("DELETE", `/api/home/kanban/${item.id}`, b.token)).status, 200);

    getDb()
      .prepare("UPDATE pomodoro SET ends_at_ms = ? WHERE user_id = ?")
      .run(Date.now() - 1000, b.userId);
    const res = await call("GET", "/api/pomodoro", b.token);
    assert.equal(res.status, 200);
    const state = await json<PomodoroState>(res);
    assert.equal(state.phase, "shortBreak");
    assert.equal(state.completedFocusSessions, 1);

    const skip = await call("POST", "/api/pomodoro/skip", b.token);
    assert.equal(skip.status, 200);
    assert.equal((await json<PomodoroState>(skip)).phase, "focus");

    // volta ao foco e pula com a tarefa apagada ainda selecionada
    const skip2 = await call("POST", "/api/pomodoro/skip", b.token);
    assert.equal(skip2.status, 200);
    const after = await json<PomodoroState>(skip2);
    assert.equal(after.completedFocusSessions, 2);
    const row = getDb()
      .prepare("SELECT completed_focus_sessions FROM pomodoro WHERE user_id = ?")
      .get(b.userId) as { completed_focus_sessions: number };
    assert.equal(row.completed_focus_sessions, 2);
  });
});

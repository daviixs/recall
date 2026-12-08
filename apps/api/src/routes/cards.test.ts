import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app } from "../app.js";
import { getDb } from "../db/client.js";
import type { FlashCard, FlashCardPublic, StudyNote } from "../schemas/cards.js";
import type { DayDetail } from "../schemas/day-log.js";
import type { HomeDashboard } from "../schemas/home.js";
import { todayDateKey } from "../services/day-log.js";
import { registerUser, setupTestDb } from "../test/helpers.js";

type ErrorBody = { error: { code: string; message: string } };
type Library = { notes: StudyNote[]; cards: FlashCard[]; dueCount: number };
type Pack = { cards: FlashCardPublic[]; note: StudyNote; source: string; difficulty: number };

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

const PACK_BODY = {
  dayFolder: "08-12-2026",
  title: "Notas 08-12-2026",
  body: "# crase.md\n\nCrase é a fusão da preposição a com o artigo a.",
};

let cleanup: () => void;
let a: { token: string; userId: string };
let b: { token: string; userId: string };
let packA: Pack;

before(async () => {
  cleanup = setupTestDb();
  process.env.LLM_PROVIDER = "mock";
  a = await registerUser();
  b = await registerUser();
});

after(() => cleanup());

describe("cards por usuário", () => {
  test("usuário novo → GET /api/cards zerado", async () => {
    const res = await call("GET", "/api/cards", a.token);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Library;
    assert.deepEqual(body.cards, []);
    assert.deepEqual(body.notes, []);
    assert.equal(body.dueCount, 0);
  });

  test("A gera pacote → 201; nota e cards cifrados no SQLite", async () => {
    const res = await call("POST", "/api/cards/packs", a.token, PACK_BODY);
    assert.equal(res.status, 201);
    packA = (await res.json()) as Pack;
    assert.equal(packA.source, "client_day");
    assert.equal(packA.difficulty, 1);
    assert.ok(packA.cards.length >= 5);
    assert.ok(packA.note.body.includes("Crase"));

    const note = getDb()
      .prepare("SELECT user_id, title, body, day_folder FROM study_notes WHERE id = ?")
      .get(packA.note.id) as { user_id: string; title: string; body: string; day_folder: string };
    assert.equal(note.user_id, a.userId);
    assert.ok(note.title.startsWith("v1:"));
    assert.ok(note.body.startsWith("v1:"));
    assert.ok(!note.body.includes("Crase"));
    assert.equal(note.day_folder, "08-12-2026");

    const cards = getDb()
      .prepare(
        "SELECT user_id, question, reference_answer, options_json FROM flash_cards WHERE note_id = ?",
      )
      .all(packA.note.id) as {
      user_id: string;
      question: string;
      reference_answer: string;
      options_json: string;
    }[];
    assert.equal(cards.length, packA.cards.length);
    for (const card of cards) {
      assert.equal(card.user_id, a.userId);
      assert.ok(card.question.startsWith("v1:"));
      assert.ok(card.reference_answer.startsWith("v1:"));
      assert.ok(card.options_json.startsWith("v1:"));
    }

    const lib = (await (await call("GET", "/api/cards", a.token)).json()) as Library;
    assert.equal(lib.cards.length, packA.cards.length);
    assert.equal(lib.notes[0]?.title, PACK_BODY.title);
  });

  test("segundo pacote do mesmo dia sobe a dificuldade só para A", async () => {
    const again = (await (
      await call("POST", "/api/cards/packs", a.token, PACK_BODY)
    ).json()) as Pack;
    assert.equal(again.difficulty, 2);

    const packB = await call("POST", "/api/cards/packs", b.token, PACK_BODY);
    assert.equal(packB.status, 201);
    assert.equal(((await packB.json()) as Pack).difficulty, 1);
    // limpa B para os testes de isolamento
    assert.equal((await call("POST", "/api/cards/reset", b.token)).status, 200);
  });

  test("B não vê cards de A", async () => {
    const lib = (await (await call("GET", "/api/cards", b.token)).json()) as Library;
    assert.deepEqual(lib.cards, []);
    assert.deepEqual(lib.notes, []);
    const due = (await (await call("GET", "/api/cards/due", b.token)).json()) as {
      cards: FlashCardPublic[];
    };
    assert.deepEqual(due.cards, []);
    const queue = (await (await call("GET", "/api/cards/session/queue", b.token)).json()) as {
      cards: FlashCardPublic[];
    };
    assert.deepEqual(queue.cards, []);
  });

  test("B responde card de A → 403; inexistente → 404", async () => {
    const cardId = packA.cards[0]!.id;
    const res = await call("POST", `/api/cards/${cardId}/answer`, b.token, { answer: "x" });
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as ErrorBody).error.code, "sem_permissao");

    const missing = await call(
      "POST",
      "/api/cards/00000000-0000-4000-8000-000000000000/answer",
      a.token,
      { answer: "x" },
    );
    assert.equal(missing.status, 404);
    assert.equal(((await missing.json()) as ErrorBody).error.code, "nao_encontrado");
  });

  test("B usa noteId de A → 403; noteId inexistente → 404", async () => {
    const res = await call("POST", "/api/cards/packs", b.token, {
      ...PACK_BODY,
      noteId: packA.note.id,
    });
    assert.equal(res.status, 403);
    const missing = await call("POST", "/api/cards/packs", a.token, {
      ...PACK_BODY,
      noteId: "00000000-0000-4000-8000-000000000000",
    });
    assert.equal(missing.status, 404);
  });

  test("pacote sem body → 400 tratado", async () => {
    const res = await call("POST", "/api/cards/packs", a.token, { dayFolder: "08-12-2026" });
    assert.equal(res.status, 400);
    const body = (await res.json()) as ErrorBody;
    assert.equal(body.error.code, "notas_obrigatorias");
    assert.match(body.error.message, /notas/i);
  });

  test("A responde → resposta/feedback e evento do dia cifrados", async () => {
    const cardId = packA.cards[0]!.id;
    const res = await call("POST", `/api/cards/${cardId}/answer`, a.token, {
      answer: "Fusão de preposição com artigo",
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { card: FlashCard };
    assert.equal(body.card.lastUserAnswer, "Fusão de preposição com artigo");

    const row = getDb()
      .prepare("SELECT last_user_answer, last_feedback FROM flash_cards WHERE id = ?")
      .get(cardId) as { last_user_answer: string; last_feedback: string };
    assert.ok(row.last_user_answer.startsWith("v1:"));
    assert.ok(row.last_feedback.startsWith("v1:"));

    const events = getDb()
      .prepare("SELECT title, detail FROM day_events WHERE user_id = ?")
      .all(a.userId) as { title: string; detail: string }[];
    assert.ok(events.length > 0);
    for (const event of events) {
      assert.ok(event.title.startsWith("v1:"));
      assert.ok(event.detail.startsWith("v1:"));
    }
  });

  test("GET /api/home/day/:date mostra só os eventos do usuário", async () => {
    const today = todayDateKey();
    const dayA = (await (await call("GET", `/api/home/day/${today}`, a.token)).json()) as DayDetail;
    assert.ok(dayA.entries.some((e) => e.kind === "review" && e.title === "Revisão"));

    const dayB = (await (await call("GET", `/api/home/day/${today}`, b.token)).json()) as DayDetail;
    assert.deepEqual(dayB.entries, []);
  });

  test("plano de hoje de B não lista cards de A", async () => {
    const homeA = (await (await call("GET", "/api/home", a.token)).json()) as HomeDashboard;
    assert.ok(homeA.planEntries.some((e) => e.kind === "sessao"));

    const homeB = (await (await call("GET", "/api/home", b.token)).json()) as HomeDashboard;
    assert.deepEqual(homeB.planEntries, []);
  });

  test("POST /api/cards/reset apaga só os cards do usuário", async () => {
    const res = await call("POST", "/api/cards/reset", b.token);
    assert.equal(res.status, 200);
    const lib = (await (await call("GET", "/api/cards", a.token)).json()) as Library;
    assert.ok(lib.cards.length > 0);
  });
});

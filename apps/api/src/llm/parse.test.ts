import { test } from "node:test";
import assert from "node:assert/strict";
import { matchReferenceOption, parsePackCards, withPackRetry } from "./parse.js";

const opts = ["Microtasks", "Macrotasks", "Call stack", "Heap"];
const open = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ kind: "open", question: `Q${i}`, referenceAnswer: `R${i}`, options: [] }));

test("gabarito por letra, rótulo e pontuação bate com a opção exata", () => {
  assert.equal(matchReferenceOption("B", opts), "Macrotasks");
  assert.equal(matchReferenceOption("a) microtasks.", opts), "Microtasks");
  assert.equal(matchReferenceOption("  call stack ", opts), "Call stack");
  assert.equal(matchReferenceOption("Nenhuma", opts), null);
});

test("pacote com cartões extras e gabarito normalizado é aceito", () => {
  const raw = JSON.stringify({
    cards: [
      ...open(4),
      { kind: "closed", question: "C1", referenceAnswer: "A", options: opts },
      { kind: "multiple_choice", question: "C2", referenceAnswer: "heap.", options: opts },
      { kind: "closed", question: "C3", referenceAnswer: "x", options: ["só uma"] },
    ],
  });
  const cards = parsePackCards(raw);
  assert.equal(cards.length, 5);
  assert.deepEqual(cards.filter((c) => c.kind === "closed").map((c) => c.referenceAnswer), ["Microtasks", "Heap"]);
});

test("pacote incompleto falha e é tentado de novo", async () => {
  let calls = 0;
  const good = JSON.stringify({
    cards: [...open(3), ...[0, 1].map((i) => ({ kind: "closed", question: `C${i}`, referenceAnswer: opts[i], options: opts }))],
  });
  const cards = await withPackRetry(async () => {
    calls++;
    return parsePackCards(calls === 1 ? JSON.stringify({ cards: open(2) }) : good);
  });
  assert.equal(calls, 2);
  assert.equal(cards.length, 5);
});

test("erro que não é de formato não é repetido", async () => {
  let calls = 0;
  await assert.rejects(withPackRetry(async () => { calls++; throw new Error("rede"); }));
  assert.equal(calls, 1);
});

test("aberta sem gabarito não derruba o pacote", () => {
  const raw = JSON.stringify({
    cards: [
      ...open(3).map((c) => ({ ...c, referenceAnswer: "" })),
      ...[0, 1].map((i) => ({ kind: "closed", question: `C${i}`, referenceAnswer: opts[i], options: opts })),
    ],
  });
  assert.equal(parsePackCards(raw).length, 5);
});

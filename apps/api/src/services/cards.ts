import {
  appendPack,
  deleteUserCardsLibrary,
  getCard,
  listCards,
  listNotes,
  upsertCard,
} from "../db/repos/cards.js";
import { assertOwner } from "../db/ownership.js";
import { badRequest, notFound } from "../http/errors.js";
import { resolveLlmProvider } from "../llm/registry.js";
import type { GeneratedPackCard } from "../llm/types.js";
import {
  LLM_PACK,
  packCompositionLabel,
  toPublicCard,
  type FlashCard,
  type FlashCardPublic,
  type GradeResult,
  type StudyNote,
} from "../schemas/cards.js";
import { nextPackDifficulty } from "./pack-difficulty.js";
import { recordDayEvent } from "./day-log.js";
import { scheduleCard } from "./srs.js";

function isDue(card: FlashCard, now = new Date()): boolean {
  return new Date(card.dueDate).getTime() <= now.getTime();
}

function sortDue(a: FlashCard, b: FlashCard): number {
  if (a.kind !== b.kind) {
    if (a.kind === "open" && b.kind === "closed") return -1;
    if (a.kind === "closed" && b.kind === "open") return 1;
  }
  return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
}

function materializeCards(
  generated: GeneratedPackCard[],
  note: StudyNote,
): FlashCard[] {
  const now = new Date().toISOString();
  return generated.map((g) => ({
    id: cryptoRandom(),
    kind: g.kind,
    question: g.question,
    referenceAnswer: g.referenceAnswer,
    options: g.kind === "closed" ? g.options : [],
    noteId: note.id,
    sourcePath: note.sourcePath,
    intervalDays: 0,
    ease: 2.5,
    repetitions: 0,
    dueDate: now,
    lastReviewedAt: null,
    lastUserAnswer: null,
    lastFeedback: null,
    queue: "new" as const,
    learningStep: 0,
    lapses: 0,
  }));
}

export function getLibrary(userId: string) {
  const notes = listNotes(userId);
  const cards = listCards(userId);
  const due = cards.filter((c) => isDue(c));
  return {
    packComposition: packCompositionLabel(),
    notes,
    cards,
    dueCount: due.length,
  };
}

export function listDue(userId: string, now = new Date()): FlashCardPublic[] {
  return listCards(userId)
    .filter((c) => isDue(c, now))
    .sort(sortDue)
    .map(toPublicCard);
}

export function buildPackQueue(userId: string, now = new Date()): FlashCardPublic[] {
  const cards = listCards(userId);
  const due = cards.filter((c) => isDue(c, now)).sort(sortDue);
  const open = due.filter((c) => c.kind === "open").slice(0, LLM_PACK.openCount);
  const closed = due
    .filter((c) => c.kind === "closed")
    .slice(0, LLM_PACK.closedCount);
  let queue = [...open, ...closed];
  if (queue.length < LLM_PACK.totalCount) {
    queue = cards.slice(0, LLM_PACK.totalCount);
  }
  return queue.map(toPublicCard);
}

/**
 * Gera pacote 3+2 a partir do markdown do dia enviado pelo Mac (`body`).
 * `noteId` (opcional) reaproveita uma nota do próprio usuário.
 */
export async function generatePack(
  userId: string,
  input: {
    noteId?: string;
    title?: string;
    body?: string;
    dayFolder?: string;
  },
): Promise<{
  packComposition: string;
  cards: FlashCardPublic[];
  note: StudyNote;
  provider: string;
  model: string;
  source: "client_day";
  difficulty: number;
}> {
  const body = input.body?.trim() ?? "";
  if (!body) {
    throw badRequest(
      "notas_obrigatorias",
      "Envie o conteúdo das notas do dia para gerar as perguntas.",
    );
  }
  if (input.noteId) assertOwner("study_notes", input.noteId, userId);

  const dayFolder = input.dayFolder?.trim() || "hoje";
  const note: StudyNote = {
    id: input.noteId ?? cryptoRandom(),
    title: input.title?.trim() || `Notas ${dayFolder}`,
    body,
    sourcePath: `${dayFolder}/`,
    dayFolder,
  };

  const difficulty = nextPackDifficulty(userId, note);

  const llm = resolveLlmProvider(userId);
  const generated = await llm.generatePack(note, { difficulty });
  const cards = materializeCards(generated.cards, note);

  appendPack(userId, note, cards);

  return {
    packComposition: packCompositionLabel(),
    cards: cards.map(toPublicCard),
    note,
    provider: generated.provider,
    model: generated.model,
    source: "client_day",
    difficulty,
  };
}

/** 404 se o card não existe, 403 se é de outro usuário. */
export async function answerCard(
  userId: string,
  id: string,
  answer: string,
): Promise<{
  result: GradeResult;
  card: FlashCard;
  provider: string;
}> {
  assertOwner("flash_cards", id, userId);
  const card = getCard(userId, id);
  if (!card) throw notFound("esse cartão");

  const llm = resolveLlmProvider(userId);
  const result = await llm.gradeAnswer(card, answer);
  let updated: FlashCard = {
    ...card,
    lastUserAnswer: answer,
    lastFeedback: result.feedback,
  };
  updated = scheduleCard(updated, result.grade);
  upsertCard(userId, updated);
  recordDayEvent(userId, {
    kind: "review",
    title: "Revisão",
    detail: `${card.question.slice(0, 120)} · ${result.grade}`,
  });
  return { result, card: updated, provider: llm.info.id };
}

/** Apaga cards e notas do usuário e devolve a biblioteca (vazia). */
export function resetCardsState(userId: string): ReturnType<typeof getLibrary> {
  deleteUserCardsLibrary(userId);
  return getLibrary(userId);
}

function cryptoRandom(): string {
  return globalThis.crypto.randomUUID();
}

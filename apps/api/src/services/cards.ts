import {
  appendPack,
  countCards,
  loadCardsState,
  replaceCardsLibrary,
  upsertCard as persistCard,
} from "../db/repos/cards.js";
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
import { DAY_FOLDER_RE } from "../schemas/vault.js";
import { nextPackDifficulty } from "./pack-difficulty.js";
import { recordDayEvent } from "./day-log.js";
import { scheduleCard } from "./srs.js";
import { getConfiguredRoot, listMarkdownInDay, readVaultNote } from "./vault.js";

type CardsState = {
  notes: StudyNote[];
  cards: FlashCard[];
};

/** App começa zerado: cards só nascem das notas do usuário. */
let state: CardsState = { notes: [], cards: [] };
let hydrated = false;

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;

  if (countCards() === 0) {
    replaceCardsLibrary(state.notes, state.cards);
    return;
  }

  state = loadCardsState();
}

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

function upsertCard(card: FlashCard): void {
  const index = state.cards.findIndex((c) => c.id === card.id);
  if (index < 0) {
    state = { ...state, cards: [...state.cards, card] };
  } else {
    state = {
      ...state,
      cards: [
        ...state.cards.slice(0, index),
        card,
        ...state.cards.slice(index + 1),
      ],
    };
  }
  persistCard(card);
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

/** Regra fechada: junta TODOS os .md do dia num unico contexto (sem ficheiro principal). */
async function noteFromVaultDay(dayFolder: string): Promise<StudyNote> {
  if (!DAY_FOLDER_RE.test(dayFolder)) {
    throw Object.assign(new Error("invalid_day_folder"), { status: 400 });
  }

  const listed = await listMarkdownInDay(dayFolder);
  if (listed.files.length === 0) {
    throw Object.assign(new Error("day_has_no_markdown"), { status: 400 });
  }

  const notes = await Promise.all(
    listed.files.map((file) => readVaultNote(file.relativePath)),
  );

  const body = notes
    .map((n) => `# ${n.name}\n\n${n.content.trim()}`)
    .join("\n\n---\n\n");

  return {
    id: cryptoRandom(),
    title: `Notas ${dayFolder}`,
    body,
    sourcePath: `${dayFolder}/`,
    dayFolder,
  };
}

function resolveNote(input?: {
  noteId?: string;
  title?: string;
  body?: string;
  dayFolder?: string;
}): StudyNote {
  ensureHydrated();
  let note = state.notes[0];
  if (input?.noteId) {
    note = state.notes.find((n) => n.id === input.noteId) ?? note;
  }
  if (!note || input?.title || input?.body) {
    return {
      id: note?.id ?? cryptoRandom(),
      title: input?.title ?? note?.title ?? "Notas do dia",
      body:
        input?.body ??
        note?.body ??
        "Conteudo para gerar o pacote 3+2.",
      sourcePath:
        note?.sourcePath ??
        `ESTUDOS/${input?.dayFolder ?? "03-12-26"}/nota.md`,
      dayFolder: input?.dayFolder ?? note?.dayFolder ?? "03-12-26",
    };
  }
  return note;
}

export function getLibrary() {
  ensureHydrated();
  const due = state.cards.filter((c) => isDue(c));
  return {
    packComposition: packCompositionLabel(),
    notes: state.notes,
    cards: state.cards,
    dueCount: due.length,
  };
}

export function listDue(now = new Date()): FlashCardPublic[] {
  ensureHydrated();
  return state.cards
    .filter((c) => isDue(c, now))
    .sort(sortDue)
    .map(toPublicCard);
}

export function buildPackQueue(now = new Date()): FlashCardPublic[] {
  ensureHydrated();
  const due = state.cards.filter((c) => isDue(c, now)).sort(sortDue);
  const open = due.filter((c) => c.kind === "open").slice(0, LLM_PACK.openCount);
  const closed = due
    .filter((c) => c.kind === "closed")
    .slice(0, LLM_PACK.closedCount);
  let queue = [...open, ...closed];
  if (queue.length < LLM_PACK.totalCount) {
    queue = state.cards.slice(0, LLM_PACK.totalCount);
  }
  return queue.map(toPublicCard);
}

/**
 * Gera pacote 3+2.
 * Preferência: `body` enviado pelo Mac (client_day).
 * Fallback de dev: só `dayFolder` + vault local no host da API.
 */
export async function generatePack(input?: {
  noteId?: string;
  title?: string;
  body?: string;
  dayFolder?: string;
}): Promise<{
  packComposition: string;
  cards: FlashCardPublic[];
  note: StudyNote;
  provider: string;
  model: string;
  source: "client_day" | "vault_day" | "manual";
  difficulty: number;
}> {
  ensureHydrated();

  let note: StudyNote;
  let source: "client_day" | "vault_day" | "manual" = "manual";

  const body = input?.body?.trim() ?? "";
  if (body) {
    const dayFolder = input?.dayFolder?.trim() || "hoje";
    note = {
      id: cryptoRandom(),
      title: input?.title?.trim() || `Notas ${dayFolder}`,
      body,
      sourcePath: `${dayFolder}/`,
      dayFolder,
    };
    source = "client_day";
  } else if (input?.dayFolder) {
    if (!getConfiguredRoot()) {
      throw Object.assign(
        new Error(
          "pack_requires_body: envie o markdown do dia (body) — vault remoto nao esta disponivel na VPS",
        ),
        { status: 400 },
      );
    }
    note = await noteFromVaultDay(input.dayFolder);
    source = "vault_day";
  } else {
    note = resolveNote(input);
  }

  const difficulty = nextPackDifficulty(note, state.cards);

  const llm = resolveLlmProvider();
  const generated = await llm.generatePack(note, { difficulty });
  const cards = materializeCards(generated.cards, note);

  state = {
    notes: [...state.notes.filter((n) => n.id !== note.id), note],
    cards: [...state.cards, ...cards],
  };
  appendPack(note, cards);

  return {
    packComposition: packCompositionLabel(),
    cards: cards.map(toPublicCard),
    note,
    provider: generated.provider,
    model: generated.model,
    source,
    difficulty,
  };
}

export async function answerCard(
  userId: string,
  id: string,
  answer: string,
): Promise<{
  result: GradeResult;
  card: FlashCard;
  provider: string;
} | null> {
  ensureHydrated();
  const card = state.cards.find((c) => c.id === id);
  if (!card) return null;

  const llm = resolveLlmProvider();
  const result = await llm.gradeAnswer(card, answer);
  let updated: FlashCard = {
    ...card,
    lastUserAnswer: answer,
    lastFeedback: result.feedback,
  };
  updated = scheduleCard(updated, result.grade);
  upsertCard(updated);
  recordDayEvent(userId, {
    kind: "review",
    title: "Revisão",
    detail: `${card.question.slice(0, 120)} · ${result.grade}`,
  });
  return { result, card: updated, provider: llm.info.id };
}

export function resetCardsState(): ReturnType<typeof getLibrary> {
  state = { notes: [], cards: [] };
  replaceCardsLibrary(state.notes, state.cards);
  hydrated = true;
  return getLibrary();
}

function cryptoRandom(): string {
  return globalThis.crypto.randomUUID();
}

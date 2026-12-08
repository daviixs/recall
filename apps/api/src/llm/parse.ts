import { z } from "zod";
import { LLM_PACK, type GradeResult } from "../schemas/cards.js";
import type { GeneratedPackCard } from "./types.js";

/** Aceita variações comuns de rótulo que alguns modelos devolvem. */
const kindSchema = z.preprocess((value) => {
  const v = String(value ?? "").trim().toLowerCase();
  if (["closed", "fechada", "multiple_choice", "multiple-choice", "mcq", "choice"].includes(v)) {
    return "closed";
  }
  if (["open", "aberta", "open_ended", "open-ended", "free"].includes(v)) {
    return "open";
  }
  return v;
}, z.enum(["open", "closed"]));

const generatedCardSchema = z.object({
  kind: kindSchema,
  question: z.string().trim().min(1),
  // Abertas às vezes vêm sem gabarito; fechadas são checadas contra as options.
  referenceAnswer: z.string().nullish().transform((v) => (v ?? "").trim()),
  options: z.array(z.string()).nullish().transform((v) => v ?? []),
});

// Sem `.length(5)`: cartões a mais são cortados abaixo; a menos falham na composição.
const packJsonSchema = z.object({
  cards: z.array(z.unknown()),
});

const gradeJsonSchema = z.object({
  grade: z.enum(["again", "hard", "good", "easy"]),
  feedback: z.string().min(1),
});

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("llm_response_missing_json");
  }
  return JSON.parse(candidate.slice(start, end + 1)) as unknown;
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** "B) Texto." → "texto" — para comparar gabarito com opções. */
function normalizeOption(value: string): string {
  return value
    .trim()
    .replace(/^\(?[a-d][).:-]\s+/i, "")
    .replace(/[.;!\s]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Devolve a opção exata que corresponde ao gabarito, ou null. */
export function matchReferenceOption(
  reference: string,
  options: string[],
): string | null {
  if (options.includes(reference)) return reference;
  const ref = reference.trim();
  // Gabarito só com a letra ("B", "b)", "(c)").
  const letter = ref.match(/^\(?([a-d])\)?[.:)]?$/i)?.[1];
  if (letter) {
    const idx = letter.toLowerCase().charCodeAt(0) - 97;
    if (options[idx] != null) return options[idx];
  }
  const normRef = normalizeOption(ref);
  const exact = options.find((o) => normalizeOption(o) === normRef);
  if (exact) return exact;
  // Gabarito que contém a opção inteira ou vice-versa (ex.: explicação extra).
  const contained = options.filter((o) => {
    const n = normalizeOption(o);
    return n.length >= 3 && (normRef.includes(n) || n.includes(normRef));
  });
  return contained.length === 1 ? contained[0]! : null;
}

export function parsePackCards(raw: string): GeneratedPackCard[] {
  const parsed = packJsonSchema.parse(extractJsonObject(raw));
  // Cartões malformados são descartados em vez de derrubar o pacote inteiro.
  const cards = parsed.cards.flatMap((c) => {
    const r = generatedCardSchema.safeParse(c);
    return r.success ? [r.data] : [];
  });

  const open = cards
    .filter((c) => c.kind === "open")
    .slice(0, LLM_PACK.openCount)
    .map((c) => ({ ...c, options: [] as string[] }));

  const closed = cards
    .filter((c) => c.kind === "closed")
    .flatMap((c) => {
      const options = [...new Set(c.options.map((o) => o.trim()).filter(Boolean))];
      if (options.length < 4) return [];
      const reference = matchReferenceOption(c.referenceAnswer, options);
      if (!reference) return [];
      // Mantém 4 opções, sempre incluindo a correta.
      const others = options.filter((o) => o !== reference).slice(0, 3);
      // Embaralha: os modelos tendem a pôr a correta sempre na opção A.
      const kept = shuffle([reference, ...others]);
      return [{ ...c, options: kept, referenceAnswer: reference }];
    })
    .slice(0, LLM_PACK.closedCount);

  if (
    open.length !== LLM_PACK.openCount ||
    closed.length !== LLM_PACK.closedCount
  ) {
    throw new Error(
      `llm_pack_invalid_composition: expected ${LLM_PACK.openCount}+${LLM_PACK.closedCount}, got ${open.length}+${closed.length}`,
    );
  }

  return [...open, ...closed];
}

/** Erro de formato da resposta (vale tentar de novo), não de rede/HTTP. */
export function isPackFormatError(err: unknown): boolean {
  if (err instanceof z.ZodError || err instanceof SyntaxError) return true;
  return err instanceof Error && /^llm_(pack_|closed_|response_missing_json)/.test(err.message);
}

/** Tenta gerar+validar até `attempts` vezes quando o problema é só o formato. */
export async function withPackRetry<T>(
  run: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await run();
    } catch (err) {
      if (!isPackFormatError(err)) throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

export function parseGradeResult(raw: string): GradeResult {
  return gradeJsonSchema.parse(extractJsonObject(raw));
}

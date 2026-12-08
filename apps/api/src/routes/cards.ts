import { Hono } from "hono";
import { z } from "zod";
import { type AppEnv, AppError, upstreamFailed } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { describeLlmError } from "../llm/llm-error.js";
import { answerBodySchema, packCompositionLabel } from "../schemas/cards.js";
import {
  answerCard,
  buildPackQueue,
  generatePack,
  getLibrary,
  listDue,
  resetCardsState,
} from "../services/cards.js";

export const cardsRoutes = new Hono<AppEnv>();

/** Erro de serviço com `status: 400` (entrada do cliente), traduzido no onError. */
function isClientError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status: unknown }).status === 400
  );
}

const generatePackBodySchema = z.object({
  noteId: z.string().uuid().optional(),
  title: z.string().min(1).optional(),
  body: z.string().optional(),
  dayFolder: z.string().optional(),
});

/** Biblioteca + composição do pacote (3+2). */
cardsRoutes.get("/", (c) => c.json(getLibrary(c.get("userId"))));

/** Cartões devidos (sem gabarito). */
cardsRoutes.get("/due", (c) =>
  c.json({
    packComposition: packCompositionLabel(),
    cards: listDue(c.get("userId")),
  }),
);

/** Fila de sessão padrão: 3 abertas + 2 fechadas. */
cardsRoutes.get("/session/queue", (c) =>
  c.json({
    packComposition: packCompositionLabel(),
    cards: buildPackQueue(c.get("userId")),
  }),
);

/** Gera pacote 3+2 via adapter LLM (OpenRouter / mock / …). */
cardsRoutes.post(
  "/packs",
  validate("json", generatePackBodySchema),
  async (c) => {
    const body = c.req.valid("json");
    try {
      const pack = await generatePack(c.get("userId"), body);
      return c.json(pack, 201);
    } catch (err) {
      // Erros 400 dos serviços seguem para o onError (traduzidos lá).
      if (err instanceof AppError || isClientError(err)) throw err;
      console.error(
        `[cards] generatePack falhou ${describeLlmError(err)} requestId=${c.get("requestId")}`,
      );
      throw upstreamFailed(
        "geracao_falhou",
        "Não consegui gerar as perguntas agora. Tente de novo em instantes.",
      );
    }
  },
);

/** Apaga cards e notas do usuário. */
cardsRoutes.post("/reset", (c) => c.json(resetCardsState(c.get("userId"))));

/** Responde um cartão → grade (LLM adapter) + SRS. */
cardsRoutes.post(
  "/:id/answer",
  validate("json", answerBodySchema),
  async (c) => {
    const { id } = c.req.param();
    const { answer } = c.req.valid("json");
    let outcome: Awaited<ReturnType<typeof answerCard>>;
    try {
      outcome = await answerCard(c.get("userId"), id, answer);
    } catch (err) {
      if (err instanceof AppError || isClientError(err)) throw err;
      console.error(
        `[cards] correção falhou ${describeLlmError(err)} requestId=${c.get("requestId")}`,
      );
      throw upstreamFailed(
        "correcao_falhou",
        "Não consegui corrigir sua resposta agora. Tente de novo em instantes.",
      );
    }
    return c.json({
      result: outcome.result,
      card: outcome.card,
      provider: outcome.provider,
    });
  },
);

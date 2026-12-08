import { LLM_PACK } from "../schemas/cards.js";
import type { FlashCard, StudyNote } from "../schemas/cards.js";
import {
  difficultyGuide,
  type PackDifficulty,
} from "../services/pack-difficulty.js";

/**
 * Prompts enxutos: o formato vem do Structured Output (JSON Schema / tool),
 * nao de um exemplo JSON colado no system.
 */

export function packSystemPrompt(difficulty: PackDifficulty = 1): string {
  return [
    "Voce gera cartoes de estudo a partir de notas Markdown.",
    `Produza exatamente ${LLM_PACK.totalCount} cartoes, nesta ordem: cards[0], cards[1] e cards[2] com kind=open (options=[]); cards[3] e cards[4] com kind=closed (exatamente 4 options).`,
    `Confira antes de responder: ${LLM_PACK.openCount} abertas + ${LLM_PACK.closedCount} fechadas = ${LLM_PACK.totalCount} cartoes.`,
    "Nas fechadas, referenceAnswer deve ser copiado caractere por caractere de uma das options.",
    "Perguntas em portugues, ancoradas no conteudo das notas do usuario.",
    difficultyGuide(difficulty),
    "A dificuldade deve ser sobre o material estudado — nao perguntas genericas nem trivia externa.",
    "Todo cartao precisa de referenceAnswer preenchido, inclusive as abertas: gabarito de 1 a 2 frases, tirado da nota.",
    "Nao invente fatos que nao estejam na nota.",
  ].join("\n");
}

export function packUserPrompt(
  note: StudyNote,
  difficulty: PackDifficulty = 1,
): string {
  return [
    `Titulo: ${note.title}`,
    `Origem: ${note.sourcePath}`,
    `Pasta do dia: ${note.dayFolder}`,
    `Nivel de dificuldade pedido: ${difficulty}/5`,
    difficultyGuide(difficulty),
    "Conteudo:",
    note.body,
  ].join("\n");
}

export function gradeSystemPrompt(): string {
  return [
    "Voce avalia a resposta de um estudante a um cartao de revisao.",
    "again = errado ou vazio; hard = parcial; good = correto; easy = correto e conciso.",
    "Seja justo com sinonimos; nao exija copia literal do gabarito.",
    "Feedback curto em portugues.",
  ].join("\n");
}

export function gradeUserPrompt(card: FlashCard, userAnswer: string): string {
  return [
    `Tipo: ${card.kind}`,
    `Pergunta: ${card.question}`,
    card.referenceAnswer.trim()
      ? `Gabarito: ${card.referenceAnswer}`
      : "Gabarito: (nao informado — avalie pelo conhecimento correto sobre o tema da pergunta)",
    card.kind === "closed"
      ? `Opcoes: ${JSON.stringify(card.options)}`
      : null,
    `Resposta do aluno: ${userAnswer}`,
  ]
    .filter(Boolean)
    .join("\n");
}

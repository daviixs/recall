import type { FlashCard, GradeResult, StudyNote } from "../schemas/cards.js";
import type { PackDifficulty } from "../services/pack-difficulty.js";

export type GeneratePackOptions = {
  /** 1–5: sobe a cada pacote gerado para o mesmo dia/origem. */
  difficulty: PackDifficulty;
};

/** IDs estáveis — o usuário escolhe um destes (Ajustes / env). */
export type LlmProviderId =
  | "mock"
  | "openrouter"
  | "openai"
  | "anthropic"
  | "google"
  | "groq"
  | "deepseek"
  | "mistral"
  | "opencode";

export type LlmProviderInfo = {
  id: LlmProviderId;
  name: string;
  /** Como autenticar (API token do usuário). */
  auth: "api_key";
  /** Env var sugerida para a key. */
  envKey: string;
  /** Base URL default (OpenAI-compat ou nativa). */
  defaultBaseUrl: string;
  /** Modelo default sugerido. */
  defaultModel: string;
  /** Compatível com Chat Completions estilo OpenAI. */
  openaiCompatible: boolean;
  docsUrl: string;
};

export type GeneratedPackCard = {
  kind: "open" | "closed";
  question: string;
  referenceAnswer: string;
  options: string[];
};

export type GeneratePackResult = {
  cards: GeneratedPackCard[];
  model: string;
  provider: LlmProviderId;
};

/**
 * Contrato único do domínio Cards.
 * Qualquer provider (OpenRouter, OpenAI, …) implementa isto.
 */
export interface LlmProvider {
  readonly info: LlmProviderInfo;

  /** Sempre 3 abertas + 2 fechadas a partir da nota (dificuldade sobe ao longo do tempo). */
  generatePack(
    note: StudyNote,
    options?: GeneratePackOptions,
  ): Promise<GeneratePackResult>;

  /** Avalia resposta do usuário (aberta ou fechada). */
  gradeAnswer(card: FlashCard, userAnswer: string): Promise<GradeResult>;
}

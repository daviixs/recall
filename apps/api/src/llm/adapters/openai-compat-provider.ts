import type { FlashCard, GradeResult, StudyNote } from "../../schemas/cards.js";
import type { LlmRuntimeConfig } from "../config.js";
import { chatCompletion } from "../openai-compatible.js";
import { parseGradeResult, parsePackCards, withPackRetry } from "../parse.js";
import {
  gradeSystemPrompt,
  gradeUserPrompt,
  packSystemPrompt,
  packUserPrompt,
} from "../prompts.js";
import {
  gradeStructuredFormat,
  packStructuredFormat,
} from "../structured-schemas.js";
import type {
  GeneratePackOptions,
  GeneratePackResult,
  LlmProvider,
  LlmProviderId,
  LlmProviderInfo,
} from "../types.js";

type CompatOptions = {
  info: LlmProviderInfo;
  config: LlmRuntimeConfig;
  extraHeaders?: Record<string, string>;
};

/**
 * Adapter OpenAI-compatible com Structured Outputs (`response_format.json_schema`).
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly info: LlmProviderInfo;
  private readonly config: LlmRuntimeConfig;
  private readonly extraHeaders: Record<string, string>;

  constructor(options: CompatOptions) {
    this.info = options.info;
    this.config = options.config;
    this.extraHeaders = options.extraHeaders ?? {};
  }

  private apiKey(): string {
    const key = this.config.apiKeys[this.info.id as LlmProviderId];
    if (!key) {
      throw new Error(
        `missing_api_key: defina ${this.info.envKey} para o provider ${this.info.id}`,
      );
    }
    return key;
  }

  private model(): string {
    return this.config.model ?? this.info.defaultModel;
  }

  private baseUrl(): string {
    return this.config.baseUrl ?? this.info.defaultBaseUrl;
  }

  async generatePack(
    note: StudyNote,
    options?: GeneratePackOptions,
  ): Promise<GeneratePackResult> {
    const difficulty = options?.difficulty ?? 1;
    const cards = await withPackRetry(async () => parsePackCards(await chatCompletion({
      provider: this.info.id,
      baseUrl: this.baseUrl(),
      apiKey: this.apiKey(),
      model: this.model(),
      messages: [
        { role: "system", content: packSystemPrompt(difficulty) },
        { role: "user", content: packUserPrompt(note, difficulty) },
      ],
      extraHeaders: this.extraHeaders,
      jsonSchema: {
        name: packStructuredFormat.name,
        description: packStructuredFormat.description,
        strict: packStructuredFormat.strict,
        schema: packStructuredFormat.schema as unknown as Record<
          string,
          unknown
        >,
      },
    })));

    return {
      cards,
      model: this.model(),
      provider: this.info.id,
    };
  }

  async gradeAnswer(card: FlashCard, userAnswer: string): Promise<GradeResult> {
    const raw = await chatCompletion({
      provider: this.info.id,
      baseUrl: this.baseUrl(),
      apiKey: this.apiKey(),
      model: this.model(),
      messages: [
        { role: "system", content: gradeSystemPrompt() },
        { role: "user", content: gradeUserPrompt(card, userAnswer) },
      ],
      temperature: 0,
      extraHeaders: this.extraHeaders,
      jsonSchema: {
        name: gradeStructuredFormat.name,
        description: gradeStructuredFormat.description,
        strict: gradeStructuredFormat.strict,
        schema: gradeStructuredFormat.schema as unknown as Record<
          string,
          unknown
        >,
      },
    });
    return parseGradeResult(raw);
  }
}

import { LlmHttpError } from "../llm-error.js";
import type { FlashCard, GradeResult, StudyNote } from "../../schemas/cards.js";
import type { LlmRuntimeConfig } from "../config.js";
import { PROVIDER_CATALOG } from "../catalog.js";
import { parseGradeResult, parsePackCards, withPackRetry } from "../parse.js";
import {
  gradeSystemPrompt,
  gradeUserPrompt,
  packSystemPrompt,
  packUserPrompt,
} from "../prompts.js";
import {
  gradeAnthropicTool,
  packAnthropicTool,
} from "../structured-schemas.js";
import type {
  GeneratePackOptions,
  GeneratePackResult,
  LlmProvider,
} from "../types.js";

type AnthropicTool = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
};

/**
 * Adapter Anthropic com structured output via tool forçada (input_schema).
 */
export class AnthropicProvider implements LlmProvider {
  readonly info = PROVIDER_CATALOG.anthropic!;
  private readonly config: LlmRuntimeConfig;

  constructor(config: LlmRuntimeConfig) {
    this.config = config;
  }

  private apiKey(): string {
    const key = this.config.apiKeys.anthropic;
    if (!key) {
      throw new Error("missing_api_key: defina ANTHROPIC_API_KEY");
    }
    return key;
  }

  private model(): string {
    return this.config.model ?? this.info.defaultModel;
  }

  private async callTool(
    system: string,
    user: string,
    tool: AnthropicTool,
    temperature: number,
  ): Promise<string> {
    const base = (this.config.baseUrl ?? this.info.defaultBaseUrl).replace(
      /\/$/,
      "",
    );
    const response = await fetch(`${base}/messages`, {
      method: "POST",
      headers: {
        "x-api-key": this.apiKey(),
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model(),
        max_tokens: 4096,
        temperature,
        system,
        tools: [tool],
        tool_choice: { type: "tool", name: tool.name },
        messages: [{ role: "user", content: user }],
      }),
    });

    if (!response.ok) {
      throw new LlmHttpError("anthropic", response.status);
    }

    const data = (await response.json()) as {
      content?: Array<{
        type: string;
        text?: string;
        name?: string;
        input?: unknown;
      }>;
    };

    const toolBlock = data.content?.find(
      (b) => b.type === "tool_use" && b.name === tool.name,
    );
    if (toolBlock?.input != null) {
      return JSON.stringify(toolBlock.input);
    }

    const text = data.content?.find((b) => b.type === "text")?.text;
    if (text) return text;
    throw new Error("anthropic_empty_structured_content");
  }

  async generatePack(
    note: StudyNote,
    options?: GeneratePackOptions,
  ): Promise<GeneratePackResult> {
    const difficulty = options?.difficulty ?? 1;
    const cards = await withPackRetry(async () => parsePackCards(await this.callTool(
      packSystemPrompt(difficulty),
      packUserPrompt(note, difficulty),
      {
        name: packAnthropicTool.name,
        description: packAnthropicTool.description,
        input_schema: packAnthropicTool.input_schema as unknown as Record<
          string,
          unknown
        >,
      },
      0.2,
    )));
    return {
      cards,
      model: this.model(),
      provider: "anthropic",
    };
  }

  async gradeAnswer(card: FlashCard, userAnswer: string): Promise<GradeResult> {
    const raw = await this.callTool(
      gradeSystemPrompt(),
      gradeUserPrompt(card, userAnswer),
      {
        name: gradeAnthropicTool.name,
        description: gradeAnthropicTool.description,
        input_schema: gradeAnthropicTool.input_schema as unknown as Record<
          string,
          unknown
        >,
      },
      0,
    );
    return parseGradeResult(raw);
  }
}

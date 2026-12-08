import { LlmHttpError } from "./llm-error.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type JsonSchemaFormat = {
  name: string;
  description?: string;
  strict?: boolean;
  schema: Record<string, unknown>;
};

export type OpenAiCompatRequest = {
  /** Id do provider (só para o erro/log). */
  provider?: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  extraHeaders?: Record<string, string>;
  /** Structured Outputs — preferido. Sem isto, cai em json_object. */
  jsonSchema?: JsonSchemaFormat;
};

/**
 * Cliente Chat Completions com Structured Outputs (`json_schema`) quando pedido.
 * OpenAI / OpenRouter / Groq / DeepSeek / Mistral / Gemini OpenAI-compat.
 */
export async function chatCompletion(
  req: OpenAiCompatRequest,
): Promise<string> {
  const url = `${req.baseUrl.replace(/\/$/, "")}/chat/completions`;

  const responseFormat = req.jsonSchema
    ? {
        type: "json_schema" as const,
        json_schema: {
          name: req.jsonSchema.name,
          description: req.jsonSchema.description,
          strict: req.jsonSchema.strict ?? true,
          schema: req.jsonSchema.schema,
        },
      }
    : { type: "json_object" as const };

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${req.apiKey}`,
      "Content-Type": "application/json",
      ...req.extraHeaders,
    },
    body: JSON.stringify({
      model: req.model,
      temperature: req.temperature ?? 0.2,
      messages: req.messages,
      response_format: responseFormat,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    // Alguns modelos no OpenRouter ainda nao aceitam json_schema — retry com json_object.
    if (
      req.jsonSchema &&
      (response.status === 400 || response.status === 422) &&
      /json_schema|response_format|structured/i.test(body)
    ) {
      return chatCompletion({ ...req, jsonSchema: undefined });
    }
    throw new LlmHttpError(req.provider ?? "openai-compat", response.status);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("llm_empty_completion");
  }
  return content;
}

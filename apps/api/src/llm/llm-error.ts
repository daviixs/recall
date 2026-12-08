/**
 * Erro HTTP de um provider de LLM. A mensagem tem só o status: o corpo da
 * resposta do provider nunca entra no erro nem no log (pode ecoar prompt/key).
 */
export class LlmHttpError extends Error {
  /** Status HTTP do provider (não é o status da nossa resposta). */
  readonly upstreamStatus: number;
  readonly provider: string;

  constructor(provider: string, status: number) {
    super(`llm_http_${status}`);
    this.name = "LlmHttpError";
    this.provider = provider;
    this.upstreamStatus = status;
  }
}

/**
 * Resumo seguro de um erro de LLM para log: provider + status HTTP, ou só o
 * código (`llm_algo`) / nome do erro. Nunca a mensagem livre nem o corpo.
 */
export function describeLlmError(err: unknown): string {
  if (err instanceof LlmHttpError) {
    return `provider=${err.provider} status=${err.upstreamStatus}`;
  }
  if (err instanceof Error) {
    const code = /^[a-z][a-z0-9_]*/.exec(err.message)?.[0];
    return code ? `erro=${code}` : `erro=${err.name}`;
  }
  return "erro=desconhecido";
}

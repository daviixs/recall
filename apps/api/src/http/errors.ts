import { randomUUID } from "node:crypto";
import type { Context, ErrorHandler, MiddlewareHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";

/** `userId` só existe depois do `requireAuth` (rotas protegidas). */
export type AppEnv = { Variables: { requestId: string; userId: string } };

export type AppErrorStatus = 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502;

export type ErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
  };
};

/** Erro que pode ir para o usuário: `message` é sempre uma frase em português. */
export class AppError extends Error {
  readonly status: AppErrorStatus;
  readonly code: string;
  readonly fields?: Record<string, string>;
  /** Só para 429: segundos até poder tentar de novo (vira `Retry-After`). */
  retryAfterSec?: number;

  constructor(
    status: AppErrorStatus,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    if (fields) this.fields = fields;
  }
}

export function badRequest(
  code: string,
  message: string,
  fields?: Record<string, string>,
): AppError {
  return new AppError(400, code, message, fields);
}

export function unauthorized(
  code = "nao_autenticado",
  message = "Entre na sua conta para continuar.",
): AppError {
  return new AppError(401, code, message);
}

export function forbidden(): AppError {
  return new AppError(403, "sem_permissao", "Você não tem acesso a este item.");
}

/** `what` é a expressão completa, ex.: `notFound("essa tarefa")`. */
export function notFound(what: string): AppError {
  return new AppError(404, "nao_encontrado", `Não encontramos ${what}.`);
}

export function conflict(code: string, message: string): AppError {
  return new AppError(409, code, message);
}

export function tooMany(retryAfterSec: number): AppError {
  const err = new AppError(
    429,
    "muitas_tentativas",
    "Muitas tentativas. Espere um pouco e tente de novo.",
  );
  err.retryAfterSec = Math.max(1, Math.ceil(retryAfterSec));
  return err;
}

/** Falha de um serviço externo (provider de LLM). */
export function upstreamFailed(code: string, message: string): AppError {
  return new AppError(502, code, message);
}

/**
 * Erros antigos dos serviços (`Object.assign(new Error("codigo"), { status })`).
 * Só o código é lido e traduzido; a mensagem crua nunca sai.
 */
const LEGACY_SERVICE_ERRORS: Record<string, [code: string, message: string]> = {
  task_not_found: ["tarefa_nao_encontrada", "Não encontramos essa tarefa."],
  task_already_done: ["tarefa_concluida", "Essa tarefa já foi concluída."],
  select_task_required: ["selecione_tarefa", "Escolha uma tarefa antes de iniciar o foco."],
  timer_running: ["timer_em_andamento", "Pause o timer antes de trocar de fase."],
  vault_root_not_directory: ["vault_invalido", "A pasta do vault não existe ou não é uma pasta."],
  invalid_path: ["caminho_invalido", "Caminho inválido."],
  path_outside_vault: ["caminho_fora_do_vault", "O caminho está fora da pasta do vault."],
  vault_not_configured: ["vault_nao_configurado", "Configure a pasta do vault nos Ajustes."],
  asset_not_found: ["arquivo_nao_encontrado", "Não encontramos esse arquivo."],
  not_a_file: ["arquivo_nao_encontrado", "Não encontramos esse arquivo."],
  only_images_allowed: ["apenas_imagens", "Só é possível abrir imagens."],
  only_markdown_allowed: ["apenas_markdown", "Só é possível ler arquivos .md."],
  invalid_day_folder: ["pasta_do_dia_invalida", "Pasta do dia inválida. Use DD-MM-AA ou DD-MM-AAAA."],
  day_has_no_markdown: ["dia_sem_notas", "Essa pasta do dia não tem arquivos .md."],
  pack_requires_body: ["notas_obrigatorias", "Envie as notas do dia para gerar as perguntas."],
  mock_has_no_api_key: ["mock_sem_chave", "O provider de teste não usa chave."],
  empty_api_key: ["chave_vazia", "Informe a chave da API."],
};

function fromLegacyServiceError(err: unknown): AppError | null {
  if (!(err instanceof Error) || !("status" in err)) return null;
  const status = Number((err as { status: unknown }).status);
  if (status !== 400 && status !== 404) return null;
  const legacyCode = err.message.split(":")[0]?.trim() ?? "";
  const known = LEGACY_SERVICE_ERRORS[legacyCode];
  if (known) return new AppError(status, known[0], known[1]);
  return status === 404
    ? new AppError(404, "nao_encontrado", "Não encontramos o que você pediu.")
    : badRequest("requisicao_invalida", "Não foi possível concluir. Confira os dados e tente de novo.");
}

function body(err: AppError, requestId?: string): ErrorBody {
  const error: ErrorBody["error"] = { code: err.code, message: err.message };
  if (err.fields) error.fields = err.fields;
  if (requestId) error.requestId = requestId;
  return { error };
}

function currentRequestId(c: Context): string | undefined {
  const id = (c.var as { requestId?: unknown }).requestId;
  return typeof id === "string" ? id : undefined;
}

/** Gera um id por requisição (`crypto.randomUUID`) e devolve em `X-Request-Id`. */
export const requestId: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = randomUUID();
  c.set("requestId", id);
  c.header("X-Request-Id", id);
  await next();
};

export const handleError: ErrorHandler<AppEnv> = (err, c) => {
  const reqId = currentRequestId(c);
  if (reqId) c.header("X-Request-Id", reqId);

  let appError: AppError | null = err instanceof AppError ? err : fromLegacyServiceError(err);

  if (
    !appError &&
    err instanceof HTTPException &&
    err.status === 400 &&
    /malformed json/i.test(err.message)
  ) {
    appError = badRequest("json_invalido", "Corpo da requisição inválido.");
  }

  if (appError) {
    if (appError.status === 429 && appError.retryAfterSec) {
      c.header("Retry-After", String(appError.retryAfterSec));
    }
    return c.json(body(appError, appError.status >= 500 ? reqId : undefined), appError.status);
  }

  console.error(`[erro_interno] requestId=${reqId ?? "-"}`, err);
  return c.json(
    {
      error: {
        code: "erro_interno",
        message: "Algo deu errado. Tente de novo.",
        ...(reqId ? { requestId: reqId } : {}),
      },
    } satisfies ErrorBody,
    500,
  );
};

export const handleNotFound: NotFoundHandler<AppEnv> = (c) => {
  const reqId = currentRequestId(c);
  if (reqId) c.header("X-Request-Id", reqId);
  return c.json(
    { error: { code: "nao_encontrado", message: "Rota não encontrada." } } satisfies ErrorBody,
    404,
  );
};

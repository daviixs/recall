import { zValidator } from "@hono/zod-validator";
import type { z } from "zod";
import { badRequest } from "./errors.js";

type Target = "json" | "query" | "param";

type Issue = z.core.$ZodIssue;

const JSON_MEDIA = /^application\/([\w.-]+\+)?json$/i;

function valueAt(data: unknown, path: readonly PropertyKey[]): unknown {
  let current: unknown = data;
  for (const key of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
}

function plural(n: number, singular: string, pluralWord: string): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

/** Frase curta em português para um issue do zod. */
export function issueMessage(issue: Issue, data: unknown): string {
  switch (issue.code) {
    case "invalid_type":
      return valueAt(data, issue.path) === undefined ? "Campo obrigatório." : "Tipo inválido.";
    case "too_small": {
      const min = Number(issue.minimum);
      if (issue.origin === "string") {
        return min <= 1 ? "Não pode ficar vazio." : `Use no mínimo ${plural(min, "caractere", "caracteres")}.`;
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return `Informe no mínimo ${plural(min, "item", "itens")}.`;
      }
      return `Deve ser no mínimo ${min}.`;
    }
    case "too_big": {
      const max = Number(issue.maximum);
      if (issue.origin === "string") return `Use no máximo ${plural(max, "caractere", "caracteres")}.`;
      if (issue.origin === "array" || issue.origin === "set") {
        return `Informe no máximo ${plural(max, "item", "itens")}.`;
      }
      return `Deve ser no máximo ${max}.`;
    }
    case "invalid_format":
      if (issue.format === "email") return "E-mail inválido.";
      if (issue.format === "uuid" || issue.format === "guid") return "Identificador inválido.";
      return "Formato inválido.";
    case "invalid_value":
      return "Valor não permitido.";
    case "unrecognized_keys":
      return "Campos não reconhecidos.";
    case "not_multiple_of":
      return "Valor inválido.";
    default:
      return "Valor inválido.";
  }
}

/** `{ "campo.sub": "mensagem" }` — primeiro issue de cada caminho vence. */
export function fieldsFromIssues(issues: readonly Issue[], data: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_";
    if (!(key in fields)) fields[key] = issueMessage(issue, data);
  }
  return fields;
}

/**
 * `zValidator` com erros tratados: inválido → 400 `dados_invalidos` com `fields`
 * em português; JSON malformado → 400 `json_invalido`.
 */
export function validate<T extends z.ZodType, K extends Target>(target: K, schema: T) {
  const inner = zValidator(target, schema, (result) => {
    if (!result.success) {
      throw badRequest(
        "dados_invalidos",
        "Confira os campos destacados.",
        fieldsFromIssues(result.error.issues as readonly Issue[], result.data),
      );
    }
  });

  const wrapped: typeof inner = async (c, next) => {
    if (target === "json") {
      const contentType = c.req.header("Content-Type") ?? "";
      const media = contentType.split(";")[0]?.trim() ?? "";
      if (JSON_MEDIA.test(media)) {
        try {
          await c.req.json();
        } catch {
          throw badRequest("json_invalido", "Corpo da requisição inválido.");
        }
      }
    }
    return inner(c, next);
  };
  return wrapped;
}

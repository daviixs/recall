/**
 * "Hoje" (streak, calendário, plano) é calculado no fuso do produto, não no
 * do container (UTC). Sobrescreva com `TZ` no ambiente se precisar.
 * Importado primeiro em `index.ts`, antes de qualquer cálculo de data.
 */
export const DEFAULT_TIMEZONE = "America/Sao_Paulo";

if (!process.env.TZ) {
  process.env.TZ = DEFAULT_TIMEZONE;
}

import { listCardSourcePaths } from "../db/repos/cards.js";
import type { StudyNote } from "../schemas/cards.js";
import { LLM_PACK } from "../schemas/cards.js";

/** 1 = recall factual … 5 = síntese/aplicação — sempre ancorado nas notas. */
export type PackDifficulty = 1 | 2 | 3 | 4 | 5;

const LEVEL_GUIDE: Record<PackDifficulty, string> = {
  1: "Nivel 1 (base): recall direto — fatos, termos e definicoes explicitas nas notas.",
  2: "Nivel 2: pedir o 'porquê' simples e relacoes obvias entre ideias das notas.",
  3: "Nivel 3: mecanismos, passos e relacoes causa-efeito presentes no texto.",
  4: "Nivel 4: comparar ideias das notas, casos-limite e aplicar o conteudo a um exemplo ainda derivado do texto.",
  5: "Nivel 5 (maximo): sintese, critica e transferencia — so com material das notas; nao invente factos externos.",
};

/**
 * Quantos pacotes 3+2 o usuário ja tem para a pasta do dia (ou sourcePath).
 * Cada pacote completo = `LLM_PACK.totalCount` cards.
 */
export function countPriorPacksForNote(userId: string, note: StudyNote): number {
  const forOrigin = listCardSourcePaths(userId).filter((sourcePath) => {
    if (note.dayFolder) {
      return (
        sourcePath === `${note.dayFolder}/` ||
        sourcePath.startsWith(`${note.dayFolder}/`)
      );
    }
    return sourcePath === note.sourcePath;
  });

  return Math.floor(forOrigin.length / LLM_PACK.totalCount);
}

/** Proximo nivel: sobe 1 por pacote ja gerado nesse dia/origem, teto 5. */
export function nextPackDifficulty(userId: string, note: StudyNote): PackDifficulty {
  const prior = countPriorPacksForNote(userId, note);
  return Math.min(5, prior + 1) as PackDifficulty;
}

export function difficultyGuide(level: PackDifficulty): string {
  return LEVEL_GUIDE[level];
}

import { randomUUID } from "node:crypto";
import { assertOwner } from "../db/ownership.js";
import { notFound } from "../http/errors.js";
import {
  deleteAllStudyItems,
  deleteStudyItemRow,
  getStudyItemRow,
  insertStudyItem,
  listStudyItemRows,
  updateStudyItemRow,
} from "../db/repos/home.js";
import type {
  CreateStudyItemBody,
  HomeDashboard,
  PlanEntry,
  StudyColumn,
  StudyItem,
  UpdateStudyItemBody,
} from "../schemas/home.js";
import { getLibrary } from "./cards.js";
import { recordDayEvent } from "./day-log.js";
import {
  buildVaultCalendar,
  loadStudiedDateKeys,
} from "./home-calendar.js";

function isSameUtcDay(iso: string | null | undefined, now: Date): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return (
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate()
  );
}

/** Plano real: cards devidos (SRS) + kanban ativo. */
export function buildTodayPlan(
  userId: string,
  items: StudyItem[],
  now = new Date(),
): { entries: PlanEntry[]; progressLabel: string } {
  // TODO(Task 7): getLibrary(userId) — cards ainda não são por usuário.
  void userId;
  const library = getLibrary();
  const due = library.cards
    .filter((c) => new Date(c.dueDate).getTime() <= now.getTime())
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const reviewedToday = library.cards.filter((c) =>
    isSameUtcDay(c.lastReviewedAt, now),
  ).length;

  const queue = items.filter(
    (item) => item.column === "todo" || item.column === "doing",
  );

  const entries: PlanEntry[] = [];

  if (due.length > 0) {
    entries.push({
      id: randomUUID(),
      title: "Sessão de cards",
      subtitle: `${due.length} cartão(ões) devido(s) · pacote 3+2`,
      kind: "sessao",
      timeRange: null,
      isCollapsedGroup: false,
      collapsedCount: null,
    });

    for (const card of due.slice(0, 3)) {
      entries.push({
        id: card.id,
        title: "Revisão",
        subtitle: card.question,
        kind: "revisao",
        timeRange: null,
        isCollapsedGroup: false,
        collapsedCount: null,
      });
    }

    if (due.length > 3) {
      entries.push({
        id: randomUUID(),
        title: `mais ${due.length - 3} revisões`,
        subtitle: "",
        kind: "revisao",
        timeRange: null,
        isCollapsedGroup: true,
        collapsedCount: due.length - 3,
      });
    }
  }

  for (const item of queue) {
    entries.push({
      id: item.id,
      title: item.title,
      subtitle: `${item.detail} · ${item.column === "doing" ? "Estudando" : "A estudar"}`,
      kind: "bloco",
      timeRange: null,
      isCollapsedGroup: false,
      collapsedCount: null,
    });
  }

  const reviewTotal = reviewedToday + due.length;
  const reviewPart =
    reviewTotal === 0
      ? "Nenhuma revisão devida"
      : `${reviewedToday} de ${reviewTotal} revisões`;
  const kanbanPart =
    queue.length === 0
      ? "kanban vazio"
      : `${queue.length} no kanban`;
  const progressLabel = `${reviewPart} · ${kanbanPart}`;

  return { entries, progressLabel };
}

export async function getHomeDashboard(
  userId: string,
  options?: {
    year?: number;
    month?: number;
    now?: Date;
  },
): Promise<HomeDashboard> {
  const now = options?.now ?? new Date();
  const year = options?.year ?? now.getFullYear();
  const month = options?.month ?? now.getMonth() + 1;

  const studiedKeys = loadStudiedDateKeys(userId);
  const calendar = buildVaultCalendar({
    year,
    month,
    now,
    studiedKeys,
  });
  const studyItems = listStudyItems(userId);
  const plan = buildTodayPlan(userId, studyItems, now);

  return {
    monthTitle: calendar.monthTitle,
    monthGoal: calendar.goal,
    calendarDays: calendar.days,
    planProgressLabel: plan.progressLabel,
    planEntries: plan.entries,
    studyItems,
  };
}

export function listStudyItems(userId: string): StudyItem[] {
  return listStudyItemRows(userId);
}

export function createStudyItem(
  userId: string,
  input: CreateStudyItemBody,
): StudyItem {
  const item: StudyItem = {
    id: randomUUID(),
    title: input.title.trim(),
    detail: input.detail.trim() || "Sem detalhe",
    column: input.column,
  };
  insertStudyItem(userId, item);
  return item;
}

/** 404 se não existe, 403 se é de outro usuário. */
export function updateStudyItem(
  userId: string,
  id: string,
  patch: UpdateStudyItemBody,
): StudyItem {
  assertOwner("study_items", id, userId);
  const current = getStudyItemRow(userId, id);
  if (!current) throw notFound("essa tarefa");

  const previousColumn = current.column;
  const updated: StudyItem = {
    ...current,
    title: patch.title?.trim() || current.title,
    detail:
      patch.detail !== undefined
        ? patch.detail.trim() || "Sem detalhe"
        : current.detail,
    column: patch.column ?? current.column,
  };
  updateStudyItemRow(userId, updated);

  if (updated.column === "done" && previousColumn !== "done") {
    recordDayEvent(userId, {
      kind: "completedStudy",
      title: updated.title,
      detail: updated.detail,
    });
  }

  return updated;
}

export function moveStudyItem(
  userId: string,
  id: string,
  column: StudyColumn,
): StudyItem {
  return updateStudyItem(userId, id, { column });
}

/** 404 se não existe, 403 se é de outro usuário. */
export function deleteStudyItem(userId: string, id: string): void {
  assertOwner("study_items", id, userId);
  deleteStudyItemRow(userId, id);
}

/** Apaga o kanban do usuário e devolve o dashboard recalculado. */
export async function resetHomeState(
  userId: string,
  now = new Date(),
): Promise<HomeDashboard> {
  deleteAllStudyItems(userId);
  return getHomeDashboard(userId, { now });
}

import {
  loadPomodoro,
  savePomodoro,
  settingsFromRow,
  type PomodoroRow,
} from "../db/repos/pomodoro.js";
import {
  DEFAULT_POMODORO_SETTINGS,
  formatDisplayTime,
  phaseSeconds,
  type PomodoroPhase,
  type PomodoroSettings,
  type PomodoroState,
} from "../schemas/pomodoro.js";
import { assertOwner } from "../db/ownership.js";
import { getStudyItemRow } from "../db/repos/home.js";
import { recordDayEvent } from "./day-log.js";
import { moveStudyItem } from "./home.js";

type InternalState = {
  phase: PomodoroPhase;
  remainingSeconds: number;
  isRunning: boolean;
  selectedTaskId: string | null;
  completedFocusSessions: number;
  settings: PomodoroSettings;
  endsAtMs: number | null;
};

function fromRow(row: PomodoroRow): InternalState {
  return {
    phase: row.phase,
    remainingSeconds: row.remainingSeconds,
    isRunning: row.isRunning,
    selectedTaskId: row.selectedTaskId,
    completedFocusSessions: row.completedFocusSessions,
    settings: settingsFromRow(row),
    endsAtMs: row.endsAtMs,
  };
}

function toRow(current: InternalState): PomodoroRow {
  return {
    focusMinutes: current.settings.focusMinutes,
    breakMinutes: current.settings.breakMinutes,
    phase: current.phase,
    remainingSeconds: current.remainingSeconds,
    isRunning: current.isRunning,
    selectedTaskId: current.selectedTaskId,
    completedFocusSessions: current.completedFocusSessions,
    endsAtMs: current.endsAtMs,
  };
}

/** Sempre do SQLite: nada de estado do Pomodoro em memória entre requisições. */
function load(userId: string): InternalState {
  return fromRow(loadPomodoro(userId));
}

function persist(userId: string, current: InternalState): void {
  savePomodoro(userId, toRow(current));
}

/**
 * Recalcula o restante a partir de `endsAtMs`. Se o ciclo venceu entre
 * requisições, conclui a fase e devolve `true` (o chamador persiste).
 */
function syncRemaining(
  userId: string,
  current: InternalState,
  now = Date.now(),
): boolean {
  if (!current.isRunning || current.endsAtMs == null) return false;

  const left = Math.max(0, Math.ceil((current.endsAtMs - now) / 1000));
  current.remainingSeconds = left;

  if (left <= 0) {
    completePhase(userId, current);
    return true;
  }
  return false;
}

function toPublic(current: InternalState): PomodoroState {
  const total = phaseSeconds(current.phase, current.settings);
  return {
    phase: current.phase,
    remainingSeconds: current.remainingSeconds,
    totalSeconds: total,
    isRunning: current.isRunning,
    selectedTaskId: current.selectedTaskId,
    completedFocusSessions: current.completedFocusSessions,
    settings: { ...current.settings },
    endsAt:
      current.endsAtMs != null
        ? new Date(current.endsAtMs).toISOString()
        : null,
    displayTime: formatDisplayTime(current.remainingSeconds),
  };
}

function pauseInternal(current: InternalState): void {
  if (current.isRunning && current.endsAtMs != null) {
    current.remainingSeconds = Math.max(
      0,
      Math.ceil((current.endsAtMs - Date.now()) / 1000),
    );
  }
  current.isRunning = false;
  current.endsAtMs = null;
}

function completePhase(userId: string, current: InternalState): void {
  current.isRunning = false;
  current.endsAtMs = null;

  if (current.phase === "focus") {
    current.completedFocusSessions += 1;
    // Só a lista do próprio usuário; tarefa apagada não pode derrubar o timer.
    const task = current.selectedTaskId
      ? getStudyItemRow(userId, current.selectedTaskId)
      : null;
    recordDayEvent(userId, {
      kind: "pomodoro",
      title: task?.title ?? "Pomodoro",
      detail: `${current.settings.focusMinutes} min de foco`,
    });
    if (task && task.column !== "done") {
      moveStudyItem(userId, task.id, "done");
    }
    current.phase = "shortBreak";
    current.remainingSeconds = phaseSeconds("shortBreak", current.settings);
  } else {
    current.phase = "focus";
    current.remainingSeconds = phaseSeconds("focus", current.settings);
  }
}

/** Cria a linha padrão (25/5, foco, 25:00) na primeira leitura do usuário. */
export function getPomodoroState(userId: string): PomodoroState {
  const current = load(userId);
  if (syncRemaining(userId, current)) persist(userId, current);
  return toPublic(current);
}

export function updatePomodoroSettings(
  userId: string,
  patch: Partial<PomodoroSettings>,
): PomodoroState {
  const current = load(userId);
  syncRemaining(userId, current);
  const next: PomodoroSettings = {
    focusMinutes: patch.focusMinutes ?? current.settings.focusMinutes,
    breakMinutes: patch.breakMinutes ?? current.settings.breakMinutes,
  };
  current.settings = next;

  if (!current.isRunning) {
    current.remainingSeconds = phaseSeconds(current.phase, next);
  }

  persist(userId, current);
  return toPublic(current);
}

/** Tarefa inexistente → 404; de outro usuário → 403; já concluída → 400. */
export function selectPomodoroTask(
  userId: string,
  taskId: string | null,
): PomodoroState {
  if (taskId != null) {
    assertOwner("study_items", taskId, userId);
    const item = getStudyItemRow(userId, taskId);
    if (!item) {
      throw Object.assign(new Error("task_not_found"), { status: 404 });
    }
    if (item.column === "done") {
      throw Object.assign(new Error("task_already_done"), { status: 400 });
    }
  }
  const current = load(userId);
  syncRemaining(userId, current);
  current.selectedTaskId = taskId;
  persist(userId, current);
  return toPublic(current);
}

export function startPomodoro(userId: string): PomodoroState {
  const current = load(userId);
  if (syncRemaining(userId, current)) persist(userId, current);
  if (current.isRunning) return toPublic(current);

  if (current.phase === "focus" && !current.selectedTaskId) {
    throw Object.assign(new Error("select_task_required"), { status: 400 });
  }

  if (current.phase === "focus" && current.selectedTaskId) {
    const item = getStudyItemRow(userId, current.selectedTaskId);
    if (item?.column === "todo") {
      moveStudyItem(userId, item.id, "doing");
    }
  }

  if (current.remainingSeconds <= 0) {
    current.remainingSeconds = phaseSeconds(current.phase, current.settings);
  }

  current.isRunning = true;
  current.endsAtMs = Date.now() + current.remainingSeconds * 1000;
  persist(userId, current);
  return toPublic(current);
}

export function pausePomodoro(userId: string): PomodoroState {
  const current = load(userId);
  syncRemaining(userId, current);
  pauseInternal(current);
  persist(userId, current);
  return toPublic(current);
}

export function resetPomodoro(userId: string): PomodoroState {
  const current = load(userId);
  syncRemaining(userId, current);
  pauseInternal(current);
  current.remainingSeconds = phaseSeconds(current.phase, current.settings);
  persist(userId, current);
  return toPublic(current);
}

/** Troca Foco/Pausa só com timer parado (tabs UI). Não conta sessão. */
export function setPomodoroPhase(
  userId: string,
  phase: PomodoroPhase,
): PomodoroState {
  const current = load(userId);
  if (syncRemaining(userId, current)) persist(userId, current);
  if (current.isRunning) {
    throw Object.assign(new Error("timer_running"), { status: 400 });
  }
  current.phase = phase;
  current.remainingSeconds = phaseSeconds(phase, current.settings);
  persist(userId, current);
  return toPublic(current);
}

export function skipPomodoro(userId: string): PomodoroState {
  const current = load(userId);
  if (syncRemaining(userId, current)) {
    // O ciclo já tinha vencido: conta só essa conclusão, não pula duas fases.
    persist(userId, current);
    return toPublic(current);
  }
  pauseInternal(current);
  completePhase(userId, current);
  persist(userId, current);
  return toPublic(current);
}

export function resetPomodoroAll(userId: string): PomodoroState {
  const settings = DEFAULT_POMODORO_SETTINGS;
  const current: InternalState = {
    phase: "focus",
    remainingSeconds: phaseSeconds("focus", settings),
    isRunning: false,
    selectedTaskId: null,
    completedFocusSessions: 0,
    settings: { ...settings },
    endsAtMs: null,
  };
  persist(userId, current);
  return toPublic(current);
}

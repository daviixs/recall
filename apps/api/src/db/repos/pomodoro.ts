import {
  DEFAULT_POMODORO_SETTINGS,
  phaseSeconds,
  type PomodoroPhase,
  type PomodoroSettings,
} from "../../schemas/pomodoro.js";
import { getDb } from "../client.js";

export type PomodoroRow = {
  focusMinutes: number;
  breakMinutes: number;
  phase: PomodoroPhase;
  remainingSeconds: number;
  isRunning: boolean;
  selectedTaskId: string | null;
  completedFocusSessions: number;
  endsAtMs: number | null;
};

type DbRow = {
  focus_minutes: number;
  break_minutes: number;
  phase: string;
  remaining_seconds: number;
  is_running: number;
  selected_task_id: string | null;
  completed_focus_sessions: number;
  ends_at_ms: number | null;
};

/** Linha do usuário; cria a padrão (25/5, foco, 25:00) na primeira leitura. */
export function loadPomodoro(userId: string): PomodoroRow {
  const row = getDb()
    .prepare("SELECT * FROM pomodoro WHERE user_id = ?")
    .get(userId) as DbRow | undefined;

  if (!row) {
    const settings = DEFAULT_POMODORO_SETTINGS;
    const initial: PomodoroRow = {
      focusMinutes: settings.focusMinutes,
      breakMinutes: settings.breakMinutes,
      phase: "focus",
      remainingSeconds: phaseSeconds("focus", settings),
      isRunning: false,
      selectedTaskId: null,
      completedFocusSessions: 0,
      endsAtMs: null,
    };
    savePomodoro(userId, initial);
    return initial;
  }

  return {
    focusMinutes: row.focus_minutes,
    breakMinutes: row.break_minutes,
    phase: row.phase as PomodoroPhase,
    remainingSeconds: row.remaining_seconds,
    isRunning: Boolean(row.is_running),
    selectedTaskId: row.selected_task_id,
    completedFocusSessions: row.completed_focus_sessions,
    endsAtMs: row.ends_at_ms,
  };
}

export function savePomodoro(userId: string, state: PomodoroRow): void {
  getDb()
    .prepare(
      `INSERT INTO pomodoro (
         user_id, focus_minutes, break_minutes, phase, remaining_seconds,
         is_running, selected_task_id, completed_focus_sessions, ends_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         focus_minutes = excluded.focus_minutes,
         break_minutes = excluded.break_minutes,
         phase = excluded.phase,
         remaining_seconds = excluded.remaining_seconds,
         is_running = excluded.is_running,
         selected_task_id = excluded.selected_task_id,
         completed_focus_sessions = excluded.completed_focus_sessions,
         ends_at_ms = excluded.ends_at_ms`,
    )
    .run(
      userId,
      state.focusMinutes,
      state.breakMinutes,
      state.phase,
      state.remainingSeconds,
      state.isRunning ? 1 : 0,
      state.selectedTaskId,
      state.completedFocusSessions,
      state.endsAtMs,
    );
}

export function settingsFromRow(row: PomodoroRow): PomodoroSettings {
  return {
    focusMinutes: row.focusMinutes,
    breakMinutes: row.breakMinutes,
  };
}

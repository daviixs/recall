import { Hono } from "hono";
import { validate } from "../http/validate.js";
import {
  selectTaskBodySchema,
  setPhaseBodySchema,
  updatePomodoroSettingsSchema,
} from "../schemas/pomodoro.js";
import {
  getPomodoroState,
  pausePomodoro,
  resetPomodoro,
  resetPomodoroAll,
  selectPomodoroTask,
  setPomodoroPhase,
  skipPomodoro,
  startPomodoro,
  updatePomodoroSettings,
} from "../services/pomodoro.js";

export const pomodoroRoutes = new Hono();

/** Estado atual (remaining recalculado se estiver rodando). */
pomodoroRoutes.get("/", (c) => c.json(getPomodoroState()));

/**
 * Altera duração do timer.
 * Body: `{ "focusMinutes": 25, "breakMinutes": 5 }` (parcial ok).
 */
pomodoroRoutes.patch(
  "/settings",
  validate("json", updatePomodoroSettingsSchema),
  (c) => {
    const patch = c.req.valid("json");
    return c.json(updatePomodoroSettings(patch));
  },
);

pomodoroRoutes.post(
  "/select-task",
  validate("json", selectTaskBodySchema),
  (c) => {
    const { taskId } = c.req.valid("json");
    return c.json(selectPomodoroTask(taskId));
  },
);

pomodoroRoutes.post(
  "/phase",
  validate("json", setPhaseBodySchema),
  (c) => {
    const { phase } = c.req.valid("json");
    return c.json(setPomodoroPhase(phase));
  },
);

pomodoroRoutes.post("/start", (c) => c.json(startPomodoro()));

pomodoroRoutes.post("/pause", (c) => c.json(pausePomodoro()));

pomodoroRoutes.post("/reset", (c) => c.json(resetPomodoro()));

pomodoroRoutes.post("/skip", (c) => c.json(skipPomodoro()));

/** Dev: zera sessões e volta settings 25/5. */
pomodoroRoutes.post("/factory-reset", (c) => c.json(resetPomodoroAll()));

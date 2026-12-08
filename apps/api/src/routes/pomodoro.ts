import { Hono } from "hono";
import type { AppEnv } from "../http/errors.js";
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

export const pomodoroRoutes = new Hono<AppEnv>();

/** Estado atual (remaining recalculado se estiver rodando). */
pomodoroRoutes.get("/", (c) => c.json(getPomodoroState(c.get("userId"))));

/**
 * Altera duração do timer.
 * Body: `{ "focusMinutes": 25, "breakMinutes": 5 }` (parcial ok).
 */
pomodoroRoutes.patch(
  "/settings",
  validate("json", updatePomodoroSettingsSchema),
  (c) => {
    const patch = c.req.valid("json");
    return c.json(updatePomodoroSettings(c.get("userId"), patch));
  },
);

pomodoroRoutes.post(
  "/select-task",
  validate("json", selectTaskBodySchema),
  (c) => {
    const { taskId } = c.req.valid("json");
    return c.json(selectPomodoroTask(c.get("userId"), taskId));
  },
);

pomodoroRoutes.post(
  "/phase",
  validate("json", setPhaseBodySchema),
  (c) => {
    const { phase } = c.req.valid("json");
    return c.json(setPomodoroPhase(c.get("userId"), phase));
  },
);

pomodoroRoutes.post("/start", (c) => c.json(startPomodoro(c.get("userId"))));

pomodoroRoutes.post("/pause", (c) => c.json(pausePomodoro(c.get("userId"))));

pomodoroRoutes.post("/reset", (c) => c.json(resetPomodoro(c.get("userId"))));

pomodoroRoutes.post("/skip", (c) => c.json(skipPomodoro(c.get("userId"))));

/** Dev: zera sessões e volta settings 25/5. */
pomodoroRoutes.post("/factory-reset", (c) => c.json(resetPomodoroAll(c.get("userId"))));

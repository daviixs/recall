import { Hono } from "hono";
import type { AppEnv } from "../http/errors.js";
import { validate } from "../http/validate.js";
import {
  createGoalBodySchema,
  updateGoalBodySchema,
} from "../schemas/streak.js";
import {
  archiveGoal,
  createGoal,
  getStreakSummary,
  toggleGoalToday,
  updateGoal,
} from "../services/streak.js";

export const streakRoutes = new Hono<AppEnv>();

streakRoutes.get("/", (c) => c.json(getStreakSummary(c.get("userId"))));

streakRoutes.post(
  "/goals",
  validate("json", createGoalBodySchema),
  (c) => {
    const body = c.req.valid("json");
    const goal = createGoal(c.get("userId"), body);
    return c.json(goal, 201);
  },
);

/** 404 se não existe/arquivada, 403 se é de outro usuário. */
streakRoutes.patch(
  "/goals/:id",
  validate("json", updateGoalBodySchema),
  (c) => {
    const { id } = c.req.param();
    const body = c.req.valid("json");
    return c.json(updateGoal(c.get("userId"), id, body));
  },
);

streakRoutes.post("/goals/:id/archive", (c) => {
  const { id } = c.req.param();
  return c.json(archiveGoal(c.get("userId"), id));
});

streakRoutes.post("/goals/:id/toggle-today", (c) => {
  const { id } = c.req.param();
  return c.json(toggleGoalToday(c.get("userId"), id));
});

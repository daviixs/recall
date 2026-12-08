import { Hono } from "hono";
import { notFound } from "../http/errors.js";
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

export const streakRoutes = new Hono();

streakRoutes.get("/", (c) => c.json(getStreakSummary()));

streakRoutes.post(
  "/goals",
  validate("json", createGoalBodySchema),
  (c) => {
    const body = c.req.valid("json");
    const goal = createGoal(body);
    return c.json(goal, 201);
  },
);

streakRoutes.patch(
  "/goals/:id",
  validate("json", updateGoalBodySchema),
  (c) => {
    const { id } = c.req.param();
    const body = c.req.valid("json");
    const goal = updateGoal(id, body);
    if (!goal) throw notFound("essa meta");
    return c.json(goal);
  },
);

streakRoutes.post("/goals/:id/archive", (c) => {
  const { id } = c.req.param();
  const goal = archiveGoal(id);
  if (!goal) throw notFound("essa meta");
  return c.json(goal);
});

streakRoutes.post("/goals/:id/toggle-today", (c) => {
  const { id } = c.req.param();
  const goal = toggleGoalToday(id);
  if (!goal) throw notFound("essa meta");
  return c.json(goal);
});

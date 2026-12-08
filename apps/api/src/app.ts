import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { requireAuthForApi } from "./auth/middleware.js";
import { type AppEnv, handleError, handleNotFound, requestId } from "./http/errors.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { cardsRoutes } from "./routes/cards.js";
import { homeRoutes } from "./routes/home.js";
import { llmRoutes } from "./routes/llm.js";
import { pomodoroRoutes } from "./routes/pomodoro.js";
import { streakRoutes } from "./routes/streak.js";
import { telemetryRoutes } from "./routes/telemetry.js";

export const app = new Hono<AppEnv>();

app.use("*", requestId);
app.use("*", logger());
app.use(
  "*",
  cors({
    origin: ["*"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    exposeHeaders: ["X-Request-Id", "Retry-After"],
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "recall-api" }));

app.route("/adminsysdavi", adminRoutes);

// Todo /api/* exige token, menos auth pública + telemetria.
app.use("/api/*", requireAuthForApi);

app.route("/api/auth", authRoutes);
app.route("/api/telemetry", telemetryRoutes);
app.route("/api/home", homeRoutes);
app.route("/api/cards", cardsRoutes);
app.route("/api/llm", llmRoutes);
app.route("/api/pomodoro", pomodoroRoutes);
app.route("/api/streak", streakRoutes);

app.notFound(handleNotFound);

app.onError(handleError);

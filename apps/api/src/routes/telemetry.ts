import { Hono } from "hono";
import { z } from "zod";
import { clientIp, rateLimit } from "../auth/rate-limit.js";
import { type AppEnv } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { recordEvent, recordInstallOnce } from "../services/app-events.js";

const TELEMETRY_MAX_PER_MINUTE = 60;
const TELEMETRY_WINDOW_MS = 60_000;

const eventSchema = z.object({
  type: z.enum(["app_install", "app_open"]),
  installId: z.string().uuid(),
});

export const telemetryRoutes = new Hono<AppEnv>();

telemetryRoutes.post("/event", validate("json", eventSchema), (c) => {
  rateLimit(
    `telemetry:${clientIp(c)}`,
    TELEMETRY_MAX_PER_MINUTE,
    TELEMETRY_WINDOW_MS,
  );
  const { type, installId } = c.req.valid("json");
  if (type === "app_install") {
    recordInstallOnce(installId);
  } else {
    recordEvent({ type, installId });
  }
  return c.body(null, 204);
});

import "./timezone.js";
import { config as loadEnv } from "dotenv";
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { initDb } from "./db/client.js";
import { assertSecurityEnv } from "./security/env.js";

loadEnv();

try {
  assertSecurityEnv();
} catch (error) {
  console.error(`[security] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

initDb();

const port = Number(process.env.PORT ?? 8787);
const hostname = process.env.HOST ?? "0.0.0.0";

console.log(`ReCall api listening on http://${hostname}:${port}`);

serve({
  fetch: app.fetch,
  port,
  hostname,
});

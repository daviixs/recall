import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { app } from "../app.js";
import { statsSummary } from "../services/app-events.js";
import { setupTestDb } from "../test/helpers.js";

describe("POST /api/telemetry/event", () => {
  let cleanup: () => void;

  afterEach(() => {
    cleanup?.();
  });

  it("accepts install without auth and is idempotent", async () => {
    cleanup = setupTestDb();
    const installId = randomUUID();
    const body = JSON.stringify({ type: "app_install", installId });
    const first = await app.request("/api/telemetry/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const second = await app.request("/api/telemetry/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(first.status, 204);
    assert.equal(second.status, 204);
    assert.equal(statsSummary().all.app_install, 1);
  });

  it("records app_open every time", async () => {
    cleanup = setupTestDb();
    const body = JSON.stringify({ type: "app_open", installId: randomUUID() });
    for (let i = 0; i < 2; i += 1) {
      const res = await app.request("/api/telemetry/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(res.status, 204);
    }
    assert.equal(statsSummary().all.app_open, 2);
  });
});

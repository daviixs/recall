import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { setupTestDb } from "../../test/helpers.js";
import {
  insertAppEvent,
  insertInstallOnce,
  listRecentAppEvents,
  statsSummary,
} from "./app-events.js";

describe("app-events repo", () => {
  let cleanup: () => void;

  afterEach(() => {
    cleanup?.();
  });

  it("recordInstallOnce is idempotent per installId", () => {
    cleanup = setupTestDb();
    const id = randomUUID();
    assert.equal(insertInstallOnce(id), true);
    assert.equal(insertInstallOnce(id), false);
    assert.equal(statsSummary().all.app_install, 1);
  });

  it("app_open always inserts and summary counts", () => {
    cleanup = setupTestDb();
    insertAppEvent({ type: "app_open", installId: "a" });
    insertAppEvent({ type: "app_open", installId: "a" });
    insertAppEvent({ type: "login", userId: "u1" });
    const summary = statsSummary();
    assert.equal(summary.all.app_open, 2);
    assert.equal(summary.all.login, 1);
    assert.equal(listRecentAppEvents(10).length, 3);
  });
});

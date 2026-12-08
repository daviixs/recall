import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { app } from "../app.js";
import { hashPassword } from "../security/crypto.js";
import { setupTestDb } from "../test/helpers.js";

describe("admin /adminsysdavi", () => {
  let cleanup: () => void;

  afterEach(() => {
    cleanup?.();
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  it("rejects bad password and accepts good password + stats", async () => {
    cleanup = setupTestDb();
    process.env.ADMIN_PASSWORD_HASH = await hashPassword("test-admin-pass");

    const bad = await app.request("/adminsysdavi/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "nope" }),
    });
    assert.equal(bad.status, 401);

    const good = await app.request("/adminsysdavi/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "test-admin-pass" }),
    });
    assert.equal(good.status, 200);
    const cookie = good.headers.get("set-cookie") ?? "";
    assert.match(cookie, /admin_session=/);

    const noCookie = await app.request("/adminsysdavi/stats");
    assert.equal(noCookie.status, 401);

    const stats = await app.request("/adminsysdavi/stats", {
      headers: { Cookie: cookie.split(";")[0]! },
    });
    assert.equal(stats.status, 200);
    const body = (await stats.json()) as { summary: { all: { login: number } } };
    assert.ok(body.summary?.all);
  });

  it("fails closed without ADMIN_PASSWORD_HASH", async () => {
    cleanup = setupTestDb();
    delete process.env.ADMIN_PASSWORD_HASH;
    const res = await app.request("/adminsysdavi/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "anything" }),
    });
    assert.equal(res.status, 500);
  });
});

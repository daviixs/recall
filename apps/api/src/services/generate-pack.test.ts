import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { AppError } from "../http/errors.js";
import { registerUser, setupTestDb } from "../test/helpers.js";
import { generatePack } from "./cards.js";

describe("generatePack client_day", () => {
  let cleanup: () => void;
  let userId: string;

  before(async () => {
    cleanup = setupTestDb();
    process.env.LLM_PROVIDER = "mock";
    delete process.env.ESTUDOS_ROOT;
    ({ userId } = await registerUser());
  });

  after(() => cleanup());

  it("accepts client body without vault root", async () => {
    const pack = await generatePack(userId, {
      dayFolder: "04-12-2026",
      title: "Notas 04-12-2026",
      body: "# nota-a.md\n\nSwiftUI usa State.\n\n---\n\n# nota-b.md\n\nSRS agenda revisoes.",
    });

    assert.equal(pack.source, "client_day");
    assert.equal(pack.note.dayFolder, "04-12-2026");
    assert.ok(pack.cards.length >= 5);
    assert.ok(pack.note.body.includes("SwiftUI"));
  });

  it("rejects dayFolder-only (sem body) com 400 em português", async () => {
    await assert.rejects(
      () => generatePack(userId, { dayFolder: "04-12-2026" }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.status, 400);
        assert.equal(err.code, "notas_obrigatorias");
        assert.match(err.message, /notas do dia/i);
        return true;
      },
    );
  });
});

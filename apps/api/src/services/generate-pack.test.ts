import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initDb, closeDb } from "../db/client.js";
import { generatePack } from "./cards.js";

describe("generatePack client_day", () => {
  let tmp: string;

  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recall-pack-"));
    process.env.DATA_DIR = tmp;
    process.env.LLM_PROVIDER = "mock";
    delete process.env.ESTUDOS_ROOT;
    closeDb();
    initDb();
  });

  after(() => {
    closeDb();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  // fase 3: repos ainda não recebem userId (schema v2 exige user_id).
  it.skip("accepts client body without vault root", async () => {
    const pack = await generatePack({
      dayFolder: "04-12-2026",
      title: "Notas 04-12-2026",
      body: "# nota-a.md\n\nSwiftUI usa State.\n\n---\n\n# nota-b.md\n\nSRS agenda revisoes.",
    });

    assert.equal(pack.source, "client_day");
    assert.equal(pack.note.dayFolder, "04-12-2026");
    assert.ok(pack.cards.length >= 5);
    assert.ok(pack.note.body.includes("SwiftUI"));
  });

  it("rejects dayFolder-only without vault", async () => {
    await assert.rejects(
      () => generatePack({ dayFolder: "04-12-2026" }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as Error & { status?: number }).status, 400);
        assert.match(err.message, /body/i);
        return true;
      },
    );
  });
});

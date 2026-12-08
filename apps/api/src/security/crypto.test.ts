import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CryptoError,
  decrypt,
  emailHash,
  encrypt,
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from "./crypto.js";
import { assertSecurityEnv } from "./env.js";

describe("hashPassword / verifyPassword", () => {
  test("usa scrypt com N=2^17, r=8, p=1 e valida a senha", async () => {
    const stored = await hashPassword("senha-forte-1");
    assert.ok(stored.startsWith("scrypt$131072$8$1$"));
    assert.equal(await verifyPassword("senha-forte-1", stored), true);
    assert.equal(await verifyPassword("senha-errada-1", stored), false);
  });

  test("dois hashes da mesma senha são diferentes", async () => {
    const a = await hashPassword("senha-forte-1");
    const b = await hashPassword("senha-forte-1");
    assert.notEqual(a, b);
  });

  test("hash malformado → false", async () => {
    assert.equal(await verifyPassword("x", "lixo"), false);
  });
});

describe("encrypt / decrypt", () => {
  test("ida e volta", () => {
    assert.equal(decrypt(encrypt("olá")), "olá");
  });

  test("duas cifras do mesmo texto diferem", () => {
    assert.notEqual(encrypt("olá"), encrypt("olá"));
  });

  test("formato v1:iv:tag:ct", () => {
    const parts = encrypt("olá").split(":");
    assert.equal(parts.length, 4);
    assert.equal(parts[0], "v1");
  });

  test("payload adulterado lança CryptoError", () => {
    const payload = encrypt("olá mundo");
    const parts = payload.split(":");
    const ct = parts[3]!;
    const swapped = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
    const tampered = [parts[0], parts[1], parts[2], swapped].join(":");
    assert.throws(() => decrypt(tampered), CryptoError);
  });

  test("payload malformado lança CryptoError", () => {
    assert.throws(() => decrypt("nada"), CryptoError);
  });
});

describe("emailHash / sha256 / randomToken", () => {
  test("emailHash é determinístico e distingue e-mails", () => {
    assert.equal(emailHash("a@x.com"), emailHash("a@x.com"));
    assert.notEqual(emailHash("a@x.com"), emailHash("b@x.com"));
  });

  test("sha256 é determinístico", () => {
    assert.equal(sha256("abc"), sha256("abc"));
    assert.notEqual(sha256("abc"), sha256("abd"));
  });

  test("randomToken gera 32 bytes base64url distintos", () => {
    const a = randomToken();
    assert.equal(Buffer.from(a, "base64url").length, 32);
    assert.notEqual(a, randomToken());
    assert.match(a, /^[A-Za-z0-9_-]+$/);
  });
});

describe("assertSecurityEnv", () => {
  test("produção sem JWT_SECRET lança erro citando JWT_SECRET", () => {
    const saved = {
      NODE_ENV: process.env.NODE_ENV,
      JWT_SECRET: process.env.JWT_SECRET,
      DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
    };
    try {
      process.env.NODE_ENV = "production";
      delete process.env.JWT_SECRET;
      process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
      assert.throws(() => assertSecurityEnv(), /JWT_SECRET/);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

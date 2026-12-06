// While a rotation is under way the app writes with the new key and reads both.
import { beforeAll, describe, expect, it } from "vitest";

const OLD = Buffer.alloc(32, 7).toString("base64"); // tests/setup/env.ts key
const NEW = Buffer.alloc(32, 5).toString("base64");
let crypto: typeof import("../../src/lib/crypto");

beforeAll(async () => {
  process.env.FIELD_ENCRYPTION_KEY = NEW;
  process.env.FIELD_ENCRYPTION_KEY_PREVIOUS = OLD;
  crypto = await import("../../src/lib/crypto"); // config() reads the environment on first use
});

describe("field encryption during a key rotation", () => {
  it("reads values written with the previous key and writes new values with the current key", () => {
    const oldValue = crypto.encryptWithKey(Buffer.from(OLD, "base64"), "guardian@demo.sprout2stem.test");
    expect(crypto.decryptField(oldValue)).toBe("guardian@demo.sprout2stem.test");

    const fresh = crypto.encryptField("new value");
    expect(crypto.decryptWithKey(Buffer.from(NEW, "base64"), fresh)).toBe("new value");
    expect(crypto.decryptWithKey(Buffer.from(OLD, "base64"), fresh)).toBeNull();
  });

  it("refuses a value encrypted with an unknown key instead of returning garbage", () => {
    const foreign = crypto.encryptWithKey(Buffer.alloc(32, 1), "secret");
    expect(() => crypto.decryptField(foreign)).toThrow(/could not be decrypted/);
  });

  it("detects tampering", () => {
    const value = crypto.encryptField("meeting link");
    const parts = value.split(".");
    const ct = Buffer.from(parts[2]!, "base64url");
    ct[0] = ct[0]! ^ 1;
    parts[2] = ct.toString("base64url");
    expect(() => crypto.decryptField(parts.join("."))).toThrow();
  });
});

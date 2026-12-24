import { describe, expect, it } from "vitest";
import { buildCsp, newNonce } from "../../src/lib/csp";

const directives = (csp: string) => Object.fromEntries(csp.split("; ").map((d) => { const [k, ...v] = d.split(" "); return [k, v]; }));

describe("content security policy", () => {
  it("allows only nonce-carrying scripts in production, with no unsafe-inline or unsafe-eval anywhere", () => {
    const csp = buildCsp({ nonce: "AAAAAAAAAAAAAAAAAAAAAAAA", dev: false, upgradeInsecure: true });
    const d = directives(csp);
    // WebAssembly may compile (the calls' on-device background blur); JavaScript eval still may not.
    expect(d["script-src"]).toEqual(["'self'", "'nonce-AAAAAAAAAAAAAAAAAAAAAAAA'", "'strict-dynamic'", "'wasm-unsafe-eval'"]);
    expect(d["style-src"]).toEqual(["'self'", "'nonce-AAAAAAAAAAAAAAAAAAAAAAAA'"]);
    expect(csp).not.toMatch(/unsafe-inline|(?<!wasm-)unsafe-eval|\*|https?:/);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'none'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["upgrade-insecure-requests"]).toEqual([]);
  });

  it("relaxes only what development needs, and skips the https upgrade off production", () => {
    const d = directives(buildCsp({ nonce: "AAAAAAAAAAAAAAAAAAAAAAAA", dev: true, upgradeInsecure: false }));
    expect(d["script-src"]).toContain("'unsafe-eval'");
    expect(d["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d["upgrade-insecure-requests"]).toBeUndefined();
  });

  it("uses a fresh, unguessable nonce each time and refuses anything that could break out of the header", () => {
    const a = newNonce();
    const b = newNonce();
    expect(a).not.toBe(b);
    expect(Buffer.from(a, "base64")).toHaveLength(18);
    expect(() => buildCsp({ nonce: "x'; script-src *", dev: false, upgradeInsecure: false })).toThrow();
    expect(() => buildCsp({ nonce: "short", dev: false, upgradeInsecure: false })).toThrow();
  });
});

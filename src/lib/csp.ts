/**
 * Content Security Policy for every page. Scripts run only if they carry the per-request nonce
 * (Next.js adds it to its own scripts) or were loaded by such a script ('strict-dynamic'). Nothing
 * is loaded from another origin: the Hub has no third-party scripts, fonts, styles or frames.
 *
 * Development relaxes two things Next.js needs for debugging: 'unsafe-eval' (React error stacks)
 * and inline styles (the dev overlay). Production uses neither.
 */
export interface CspOptions {
  nonce: string;
  /** NODE_ENV === "development" */
  dev: boolean;
  /** APP_ENV === "production": ask browsers to upgrade any http:// subresource to https:// */
  upgradeInsecure: boolean;
}

export function buildCsp({ nonce, dev, upgradeInsecure }: CspOptions): string {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error("CSP nonce must be a random base64 value");
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    // 'wasm-unsafe-eval' lets WebAssembly compile (the calls' background blur, worked out on the device);
    // it does not allow JavaScript eval.
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'", ...(dev ? ["'unsafe-eval'"] : [])],
    ["style-src", "'self'", dev ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    ["img-src", "'self'", "data:"],
    ["font-src", "'self'"],
    ["connect-src", "'self'"],
    ["media-src", "'self'"],
    ["object-src", "'none'"],
    ["frame-src", "'none'"],
    ["worker-src", "'self'"],
    ["base-uri", "'none'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  if (upgradeInsecure) directives.push(["upgrade-insecure-requests"]);
  return directives.map((d) => d.join(" ")).join("; ");
}

/** 144 bits from the platform CSPRNG, base64-encoded. A new one for every request. */
export function newNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64");
}

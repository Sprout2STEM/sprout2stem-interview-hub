import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
// Windows ships Microsoft Edge, so the suite needs no browser download there. Elsewhere, set
// PW_CHANNEL (for example "chrome") or run `npx playwright install chromium` once.
const channel = process.env.PW_CHANNEL ?? (process.platform === "win32" ? "msedge" : undefined);
// Playwright's Firefox build is unsigned, and Windows Smart App Control refuses to start it, so
// Firefox runs where it can: anywhere other than Windows (e.g. CI), or when PW_FIREFOX=1.
const withFirefox = process.env.PW_FIREFOX === "1" || process.platform !== "win32";
// The call test needs Edge's fake camera and microphone.
const chromiumOnlySpecs = /responsive\.spec|a11y\.spec|call\.spec|call-features\.spec|meetings\.spec/;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  // Chromium (Edge) runs everything. WebKit (the engine behind every iPhone browser) and Firefox
  // run every chromiumOnlySpecs test; they need `npx playwright install webkit firefox` once. Run a
  // single engine with `npx playwright test --project=desktop`.
  projects: [
    {
      name: "desktop",
      // A fake camera and microphone, so the video call test can run without real devices.
      use: { ...devices["Desktop Chrome"], channel, launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } },
      testIgnore: /responsive\.spec/,
    },
    // Twice the time for WebKit and Firefox: in tests they draw the living sea without a graphics chip, which is slow.
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: chromiumOnlySpecs, timeout: 120_000 },
    ...(withFirefox ? [{ name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: chromiumOnlySpecs, timeout: 120_000 }] : []),
    { name: "phone", use: { ...devices["Pixel 7"], channel }, testMatch: /responsive\.spec/ },
    { name: "iphone", use: { ...devices["iPhone 13"] }, testMatch: /responsive\.spec/ },
    {
      name: "tablet",
      use: { browserName: "chromium", channel, viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      testMatch: /responsive\.spec/,
    },
  ],
  webServer: {
    command: "npx tsx --conditions=react-server scripts/e2e-server.ts",
    url: `http://localhost:${PORT}/api/health`,
    timeout: 600_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
  },
});

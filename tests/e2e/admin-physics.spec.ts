import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

// WebKit's Windows test build draws about one frame a second, too few to watch a spring settle (real Safari draws normally).
const slowWebkit = (browserName: string) => browserName === "webkit" && process.platform === "win32";

// Part 4 of the physics on the admin pages (docs/superpowers/specs/2026-12-16-admin-call-physics-design.md).
test("new requests drop into the list, the counts roll, and the scorecard dial swings to the level", async ({ page, browserName }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  // Pretend the list was last looked at a moment ago, then a request arrives.
  await page.evaluate(() => localStorage.setItem("hub_admin_seen", String(Date.now() - 2000)));
  const id = await seedRequest(`Drop${Date.now() % 100000}`);
  await page.goto("/admin");
  await expect(page.locator("tbody tr.row-drop").first()).toBeAttached();
  const counts = page.locator(".count-roll");
  await expect(counts).toHaveCount(2);
  expect(Number(await counts.first().getAttribute("data-count"))).toBeGreaterThan(0);

  await page.goto(`/admin/requests/${id}`);
  const criterion = page.getByRole("region", { name: "Your scorecard" }).locator("fieldset[data-criterion]").first();
  await criterion.locator('input[type="radio"][value="3"]').check();
  const gauge = criterion.locator("svg.level-gauge");
  await expect(gauge).toHaveAttribute("data-level", "3");
  if (slowWebkit(browserName)) return; // the needle gets there, but only after many seconds of slow frames
  const levels = await criterion.locator('input[type="radio"]').count();
  const want = -80 + (160 * 2) / (levels - 1);
  await expect.poll(() => gauge.locator(".lg-needle").evaluate((el) => parseFloat(getComputedStyle(el).rotate)), { timeout: 10_000 }).toBeCloseTo(want, 0);
});

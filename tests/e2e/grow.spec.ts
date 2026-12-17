import { expect, test, type Page } from "@playwright/test";

// "Watch it grow" (docs/superpowers/specs/2026-12-16-watch-it-grow-design.md): right after the hero,
// scrolling plays a Blender time-lapse of the clover growing from a seed.
const slowWebkit = (browserName: string) => browserName === "webkit" && process.platform === "win32";
const SLOW = "WebKit's Windows test build draws about one frame a second, too few to scrub a time-lapse (covered on Chromium; real Safari draws normally)";

const scrollTo = async (page: Page, p: number) => {
  const scene = page.locator("[data-grow]");
  const [top, span] = await scene.evaluate((el) => [el.getBoundingClientRect().top + window.scrollY, (el as HTMLElement).offsetHeight - window.innerHeight]);
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top + p * span);
};
const frameOf = (page: Page) => page.locator("[data-grow]").evaluate((el) => Number((el as HTMLElement).dataset.frame ?? -1));

test("scrolling grows the clover from a seed: the frames advance, each chapter lights in turn, and the bloom ends in 8K", async ({ page, browserName }) => {
  test.skip(slowWebkit(browserName), SLOW);
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const scene = page.locator("[data-grow]");
  await expect(scene).toHaveAttribute("data-mode", "scroll");
  await expect(page.getByRole("heading", { level: 2, name: "Watch it grow" })).toBeVisible();
  const moments = page.getByRole("list", { name: "Seed to bloom" }).getByRole("listitem");
  await expect(moments).toHaveCount(4);

  // Arriving: frames start loading before the scene is reached, coarse ones first; it begins as a seed.
  await scrollTo(page, 0);
  await expect(scene).toHaveAttribute("data-tier", "m");
  await expect.poll(() => scene.evaluate((el) => Number((el as HTMLElement).dataset.loaded ?? 0)), { timeout: 30_000 }).toBeGreaterThan(12);
  await expect(scene).toHaveAttribute("data-beat", "seed");
  await expect.poll(() => frameOf(page)).toBe(0);
  // The holographic readout: growth 0% at the seed; each chapter is numbered as a stage.
  const readout = page.locator(".grow-readout");
  await expect(scene).toHaveAttribute("data-growth", "0");
  await expect(readout).toContainText("0%");
  await expect(moments.nth(2)).toContainText("Stage 03 / 04");
  const first = await page.locator(".grow-canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.4));

  // Scrolling plays the growth: each chapter lights as its part grows, the ones before it passed.
  for (const [p, beat, i] of [[0.15, "roots", 0], [0.33, "stem", 1], [0.6, "leaves", 2], [0.95, "bloom", 3]] as const) {
    await scrollTo(page, p);
    await expect(scene).toHaveAttribute("data-beat", beat);
    await expect(moments.nth(i)).toHaveAttribute("data-state", "lit");
    if (i > 0) await expect(moments.nth(i - 1)).toHaveAttribute("data-state", "past");
  }
  await expect.poll(() => frameOf(page), { timeout: 20_000 }).toBe(95);
  await expect(scene).toHaveAttribute("data-growth", "100");
  await expect(readout).toContainText("100%");
  expect(await page.locator(".grow-canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.4))).not.toBe(first);
  // The bloom is swapped for its 8K render (the size that suits this screen), and the bee comes to visit.
  const final = page.locator(".grow-final");
  await expect(final).toHaveAttribute("data-on", "1", { timeout: 30_000 });
  expect(await final.locator("img").evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/\/art\/grow-bloom-\d+\.(avif|webp)$/);
  await expect(scene).toHaveAttribute("data-bee", "1");

  // Scrolling back runs it backwards, to the seed.
  await scrollTo(page, 0);
  await expect.poll(() => frameOf(page), { timeout: 20_000 }).toBe(0);
  await expect(scene).toHaveAttribute("data-beat", "seed");
  await expect(final).not.toHaveAttribute("data-on", "1");
});

test("a phone gets the full-scale strips around the plant, and one caption at a time", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), SLOW);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })).newPage();
  await page.goto("/");
  const scene = page.locator("[data-grow]");
  await expect(scene).toHaveAttribute("data-mode", "scroll");
  await scrollTo(page, 0.6);
  await expect(scene).toHaveAttribute("data-tier", "h");
  await expect(scene).toHaveAttribute("data-beat", "leaves");
  await expect.poll(() => page.locator(".grow-moment").evaluateAll((els) => els.filter((el) => Number(getComputedStyle(el).opacity) > 0.5).length)).toBe(1);
  // One plate of the scene, then only the strips around the plant (the sharp ones, for this screen).
  const fetched = () => page.evaluate(() => performance.getEntriesByType("resource").map((r) => new URL(r.name).pathname));
  await expect.poll(async () => (await fetched()).some((p) => /^\/art\/grow\/h-\d{3}\.(avif|webp)$/.test(p))).toBe(true);
  const paths = await fetched();
  expect(paths.some((p) => /^\/art\/grow-plate-2560\.(avif|webp)$/.test(p))).toBe(true);
  expect(paths.some((p) => /^\/art\/grow\/m-/.test(p))).toBe(false);
  await page.context().close();
});

test("with reduced motion, the four moments are still pictures with their captions", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })).newPage();
  await page.goto("/");
  const scene = page.locator("[data-grow]");
  await expect(scene).not.toHaveAttribute("data-mode", /.+/);
  await expect(page.locator(".grow-stage")).toBeHidden();
  const moments = page.getByRole("list", { name: "Seed to bloom" }).getByRole("listitem");
  await expect(moments).toHaveCount(4);
  for (const [i, word] of ["Roots", "Stem", "Leaves", "Bloom"].entries()) {
    await expect(moments.nth(i)).toContainText(word);
    const still = moments.nth(i).locator("img.grow-still");
    await still.scrollIntoViewIfNeeded();
    await expect(still).toBeVisible();
    // (naturalWidth of a srcset picture is its width at the size it's shown, so: loaded and not empty.)
    await expect.poll(() => still.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(300);
    expect(await still.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(new RegExp(String.raw`/art/grow-${["roots", "stem", "leaves", "bloom"][i]}-\d+\.(avif|webp)$`));
  }
  // Still is still: nothing scrubs, nothing is drawn.
  expect(await scene.evaluate((el) => (el as HTMLElement).dataset.frame ?? null)).toBeNull();
  await page.context().close();
});

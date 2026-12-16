import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

// The cinematic home page, built from the two approved reference frames: the sprout as a lit hero
// object with leader-line callouts for chapters I–IV, the chapters on a rail that scroll slides
// sideways, dust in the light, spring-tilt cards and a magnetic main button.

const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const frameOf = (page: Page) => page.locator("canvas.scene-dust").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.5));

test("the hero shot: the clover with a callout for each chapter", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Help younger students grow into scientists, builders and makers." })).toBeVisible();
  const callouts = page.locator(".callout");
  await expect(callouts).toHaveCount(4);
  for (const [i, word] of ["Roots", "Stem", "Leaves", "Bloom"].entries()) {
    await expect(callouts.nth(i)).toContainText(word);
    await expect(callouts.nth(i)).toBeVisible();
  }
  await settle(page);
  // Every leader line is fully drawn, and every label sits inside the frame.
  const lines = await page.locator(".callout-line").evaluateAll((els) => els.map((el) => getComputedStyle(el).strokeDashoffset));
  expect(lines).toEqual(["0px", "0px", "0px", "0px"]);
  const inFrame = await callouts.evaluateAll((els) => els.every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; }));
  expect(inFrame).toBe(true);

  // The clover is a Blender render of the local sky, loaded as AVIF or WebP at a size that suits the screen.
  const photo = page.locator(".hero-shot .sky-photo img");
  await expect(photo).toHaveCount(1);
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(1000);
  expect(await photo.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/\/art\/sky-(dawn|day|golden|dusk|night)-(clear|overcast|snow)-\d+\.(avif|webp)$/);
  // The headline never sits on the plant: the copy ends before the first callout begins.
  const copyRight = await page.getByRole("heading", { level: 1 }).evaluate((el) => el.getBoundingClientRect().right);
  const firstCallout = await callouts.evaluateAll((els) => Math.min(...els.map((el) => el.getBoundingClientRect().left)));
  expect(copyRight).toBeLessThan(firstCallout);
});

test("scrolling slides along the rail, lighting each chapter in turn", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const rail = page.getByRole("list", { name: "Recruitment timeline" });
  const cards = rail.getByRole("listitem");
  await expect(cards).toHaveCount(4);
  for (const [i, title] of ["Request an interview", "Pick your time", "Interview", "Hear back"].entries()) {
    await expect(cards.nth(i)).toContainText(title);
    await expect(cards.nth(i).locator("img")).toHaveAttribute("src", new RegExp(String.raw`/art/clover-${i}-\d+\.webp$`));
  }
  const section = page.locator("[data-rail]");
  await expect(section).toHaveAttribute("data-mode", "slide"); // measured once the page is interactive
  const top = await section.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const travel = await section.evaluate((el) => (el as HTMLElement).offsetHeight - window.innerHeight);
  expect(travel).toBeGreaterThan(300);

  await page.evaluate((y) => window.scrollTo(0, y), top);
  await expect(cards.nth(0)).toHaveAttribute("data-state", "lit");
  await page.evaluate((y) => window.scrollTo(0, y), top + travel);
  await expect(cards.nth(3)).toHaveAttribute("data-state", "lit");
  await expect(cards.nth(0)).toHaveAttribute("data-state", "past");
  await expect.poll(() => rail.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeLessThan(-200);
  await expect.poll(() => page.locator(".rail-fill").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(0.95);
});

test("on a phone, and with reduced motion, the rail is a plain list", async ({ browser }) => {
  for (const options of [{ viewport: { width: 375, height: 812 } }, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" as const }]) {
    const page = await (await browser.newContext(options)).newPage();
    await page.goto("/");
    const rail = page.getByRole("list", { name: "Recruitment timeline" });
    await rail.scrollIntoViewIfNeeded();
    expect(await rail.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
    for (const card of await rail.getByRole("listitem").all()) {
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible();
      // Each chapter's render loads as it comes into view.
      await expect.poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await page.context().close();
  }
});

test("dust drifts in the light, but not behind a call, and holds still with reduced motion", async ({ page, browser }) => {
  await page.goto("/");
  await expect(page.locator("canvas.scene-dust")).toHaveCount(1);
  const first = await frameOf(page);
  await page.waitForTimeout(500);
  expect(await frameOf(page)).not.toBe(first);
  await page.goto("/call/00000000-0000-4000-8000-000000000000/not-the-right-key-at-all-123456");
  await page.waitForLoadState("load");
  await expect(page.locator("canvas.scene-dust")).toHaveCount(0);

  const still = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await still.goto("/");
  await still.waitForTimeout(300);
  const a = await frameOf(still);
  await still.waitForTimeout(500);
  expect(await frameOf(still)).toBe(a);
  await still.context().close();
});

test("cards tilt toward the pointer on springs, and the main button leans in", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("[data-rail]")).toHaveAttribute("data-mode", "slide"); // interactive
  const cta = page.locator(".magnetic").first();
  const c = (await cta.boundingBox())!;
  await page.mouse.move(c.x + c.width + 30, c.y + c.height / 2, { steps: 5 });
  await expect.poll(() => cta.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(2);

  const card = page.locator(".tilt").first();
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2);
  await page.mouse.move(box.x + box.width * 0.92, box.y + box.height * 0.15, { steps: 4 });
  await expect.poll(() => card.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
  await page.mouse.move(5, 5);
  await expect.poll(() => card.evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return Math.abs(m.m13) + Math.abs(m.m23); }), { timeout: 4000 }).toBeLessThan(0.001);
});

/** Records the animations each page change plays (Chromium runs React's view transitions). */
async function recordTransitions(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __vt: string[] };
    w.__vt = [];
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    (document as unknown as { startViewTransition: typeof start }).startViewTransition = ((arg: Parameters<typeof start>[0]) => {
      const vt = start(arg);
      vt.ready.then(() => w.__vt.push(...document.getAnimations().map((a) => (a as CSSAnimation).animationName).filter(Boolean))).catch(() => {});
      return vt;
    }) as typeof start;
  });
}
const played = (page: Page) => page.evaluate(() => (window as unknown as { __vt: string[] }).__vt);

test("pages slide the way you're travelling: forward to the right, back to the left", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "View transition types are a Chromium feature here");
  await page.setViewportSize({ width: 1440, height: 900 });
  await recordTransitions(page);
  await page.goto("/");
  await page.locator(".magnetic").getByRole("link", { name: "Request an interview" }).click();
  await expect(page).toHaveURL(/\/apply$/);
  await expect.poll(() => played(page)).toEqual(expect.arrayContaining(["slide-in-from-right", "slide-out-to-left"]));

  await page.evaluate(() => ((window as unknown as { __vt: string[] }).__vt = []));
  await page.getByRole("link", { name: /Sprout2STEM/ }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => played(page)).toEqual(expect.arrayContaining(["slide-in-from-left", "slide-out-to-right"]));
});

test("a request opens like a broadcast: the name arrives as a lower third, then each section rises in turn", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  const id = await seedRequest(`Third${Date.now() % 100000}`);
  await page.goto(`/admin/requests/${id}`);
  const third = page.locator(".lower-third");
  await expect(third).toBeVisible();
  await expect(third.getByRole("heading", { level: 1 })).toContainText("Third");
  expect(await third.evaluate((el) => getComputedStyle(el, "::before").animationName)).toBe("lt-bar");
  expect(await third.locator("h1").evaluate((el) => getComputedStyle(el).animationName)).toBe("lt-wipe");
  expect(await page.locator("section.panel-rise").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("rise-in");
  // The sections start one after another.
  const delays = await page.locator("section.panel-rise").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).animationDelay)));
  expect(delays.length).toBeGreaterThan(2);
  expect(delays[1]!).toBeGreaterThan(delays[0]!);
  expect(delays[2]!).toBeGreaterThan(delays[1]!);
  await settle(page);
  expect(await third.locator("h1").evaluate((el) => getComputedStyle(el).clipPath)).toMatch(/^(none|inset\(0px\))$/);
});

import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, DOMAIN, fillDetails, resetRateLimits, seedRequest, setAdminPassword, signInAdmin, startForm } from "./helpers";

// The living sea behind every page (src/components/sea/engine.ts): that it's there, that it never gets in
// the way of reading, typing or pressing things, and that it stops when it should.
//
// Playwright's own WebKit for Windows paints without a graphics chip, so there the sea rightly gives up and
// holds still. These tests press "Turn motion on" first (as anyone could), and the ones that watch the
// physics itself run in Chromium only.
test.beforeEach(async ({ page }) => page.addInitScript(() => { if (!localStorage.getItem("hub-motion")) localStorage.setItem("hub-motion", "on"); }));
const physicsOnly = (browserName: string) => test.skip(browserName !== "chromium", "no graphics chip: too slow to time the physics");
const sea = (page: Page) => page.evaluate(() => document.documentElement.dataset.sea ?? "none");
const painted = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>(".sea-back")!;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
/** Animations still running once everything that plays once has finished. */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSAnimation).animationName ?? "transition"));
/** Blocks the physics is holding away from their place. */
const afloat = (page: Page) => page.locator("main :is(.card, .cream-panel, .ticket, [data-solid])").evaluateAll((els) => els.filter((e) => (e as HTMLElement).style.transform).length);

/** A request's own booking page, made the way an applicant makes it. */
async function bookingPage(browser: Browser): Promise<string> {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await startForm(page);
  await fillDetails(page, `sea.${Date.now()}@${DOMAIN}`);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/book\//);
  const path = new URL(page.url()).pathname;
  await page.context().close();
  return path;
}

test("the sea is alive on the public pages and in the admin area", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  for (const path of ["/", "/apply", "/privacy", "/admin"]) {
    await page.goto(path);
    await expect.poll(() => sea(page), path).toBe("live");
    await expect.poll(() => painted(page), path).toBeGreaterThan(500);
  }
  await signInAdmin(page);
  for (const path of ["/admin", "/admin/times", "/admin/meetings", "/admin/settings"]) {
    await page.goto(path);
    await expect.poll(() => sea(page), path).toBe("live");
  }
});

test("a splash rocks the blocks nearby, and they settle exactly where they were", async ({ page, browserName }) => {
  physicsOnly(browserName);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await page.getByRole("heading", { name: "How it works" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, 560));
  const card = page.getByRole("listitem").filter({ hasText: "1. Request an interview" });
  await expect.poll(() => afloat(page), { timeout: 15_000 }).toBe(0);
  const before = await card.boundingBox();
  await page.mouse.click(70, before!.y + 100); // open water beside the first step
  await expect.poll(() => card.evaluate((e) => (e as HTMLElement).style.transform)).toContain("translate3d");
  await page.mouse.move(70, 5);
  await expect.poll(() => afloat(page), { timeout: 15_000 }).toBe(0);
  expect(await card.boundingBox()).toEqual(before);
  expect(await card.getAttribute("style")).toBeNull();
});

test("the boat can be picked up and dropped back in the water", async ({ page, browserName }) => {
  physicsOnly(browserName);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const boat = page.locator(".hero-boat");
  await expect(boat).toHaveAttribute("data-held", "no");
  await page.waitForTimeout(1500);
  const at = (await boat.boundingBox())!;
  const x = at.x + at.width / 2, y = at.y + at.height * 0.8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(boat).toHaveAttribute("data-held", "yes");
  await page.mouse.move(x + 260, y - 130, { steps: 12 });
  await expect.poll(async () => (await boat.boundingBox())!.x - at.x).toBeGreaterThan(180);
  await page.mouse.up();
  await expect(boat).toHaveAttribute("data-held", "no");
  // Dropped, it falls back in and floats: its hull at the waterline again.
  const above = () => page.evaluate(() => document.querySelector(".hero-sky")!.getBoundingClientRect().bottom - document.querySelector(".hero-boat")!.getBoundingClientRect().bottom);
  await expect.poll(above, { timeout: 20_000 }).toBeLessThan(26);
  await page.waitForTimeout(1500);
  expect(Math.abs(await above())).toBeLessThan(30);
});

test("a form holds still while someone types in it", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await startForm(page);
  const form = page.locator("main .card").first();
  await page.mouse.click(120, 500); // a wave is on its way
  await page.getByLabel("First name").focus();
  await expect.poll(() => form.evaluate((e) => (e as HTMLElement).style.transform)).toBe("");
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(100 + i * 12, 350 + i * 20);
    await page.keyboard.press("a");
    expect(await form.evaluate((e) => (e as HTMLElement).style.transform)).toBe("");
  }
  await expect(page.getByLabel("First name")).toBeFocused();
  await expect(page.getByLabel("First name")).toHaveValue("a".repeat(12));
});

test("words straight on the water stay easy to read, even with a wave going past", async ({ page }) => {
  test.slow();
  for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect.poll(() => painted(page)).toBeGreaterThan(500);
    // Hide the words, keep their places and colours, and photograph what's really behind them.
    const words = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".hero-water :is(p, li):not(:has(a))")].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        const s = getComputedStyle(el);
        const ink = s.color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
        // WCAG 1.4.3: 3 to 1 is enough for large words (24px, or 18.66px in bold), 4.5 for the rest.
        const px = parseFloat(s.fontSize);
        const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
        el.style.color = "transparent";
        return { text: el.textContent!.trim().slice(0, 30), x: r.x, y: r.y, w: r.width, h: r.height, ink, need };
      }));
    expect(words.length).toBeGreaterThan(3);
    const at = words[1]!;
    await page.mouse.click(Math.max(12, at.x - 24), at.y + 10); // a ring starts right beside the words
    for (let i = 0; i < 7; i++) {
      const photo = (await page.screenshot()).toString("base64");
      const worst = await page.evaluate(async ({ photo, words }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${photo}`;
        await img.decode();
        const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const scale = img.width / innerWidth;
        const lum = (rgb: number[]) => {
          const [r, g, b] = rgb.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        return words.map((w) => {
          const d = ctx.getImageData(w.x * scale, w.y * scale, w.w * scale, w.h * scale).data;
          const lights: number[] = [];
          for (let i = 0; i < d.length; i += 4) lights.push(lum([d[i]!, d[i + 1]!, d[i + 2]!]));
          lights.sort((a, b) => b - a);
          // The lightest 1 in 200 of the points behind the words (one lone speck doesn't make a word hard to read).
          return { text: w.text, need: w.need, contrast: (lum(w.ink) + 0.05) / (lights[Math.floor(lights.length / 200)]! + 0.05) };
        }).sort((a, b) => a.contrast / a.need - b.contrast / b.need)[0]!;
      }, { photo, words });
      expect(worst.contrast, `"${worst.text}" at ${size.width}px`).toBeGreaterThanOrEqual(worst.need);
    }
  }
});

test("good news brings clover confetti, which clears itself away", async ({ page, browserName }) => {
  physicsOnly(browserName);
  await page.goto("/apply/thanks?ref=S2S-0042");
  await expect(page.locator(".sea-front")).toBeVisible();
  await expect(page.locator(".sea-front")).toBeHidden({ timeout: 12_000 });
  await expect(page.getByText("S2S-0042")).toBeVisible();
});

test("it goes to sleep when nobody touches the page, and wakes at a touch", async ({ page, browserName }) => {
  physicsOnly(browserName);
  await page.clock.install();
  await page.goto("/privacy");
  await expect.poll(async () => { await page.clock.runFor(100); return sea(page); }).toBe("live");
  await page.clock.runFor(48_000);
  expect(await sea(page)).toBe("asleep");
  expect(await moving(page)).toEqual([]);
  await page.mouse.move(40, 500);
  await page.clock.runFor(100);
  expect(await sea(page)).toBe("live");
});

test("the pause button stops everything, is remembered, and starts it again", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => sea(page)).toBe("live");
  await page.getByRole("button", { name: "Pause motion" }).focus();
  await page.keyboard.press("Enter");
  for (const path of ["/", "/apply"]) {
    if (path !== "/") await page.goto(path);
    await expect(page.getByRole("button", { name: "Turn motion on" })).toBeVisible();
    expect(await sea(page)).toBe("none");
    await expect.poll(() => moving(page), path).toEqual([]);
    expect(await afloat(page)).toBe(0);
    await expect(page.locator(".wave")).toBeVisible(); // the still drawing is back
  }
  await page.getByRole("button", { name: "Turn motion on" }).click();
  await expect.poll(() => sea(page)).toBe("live");
});

test("a computer too slow to show it smoothly gets the still page, and can still turn it on", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  // Every frame arrives late, as on a very weak computer.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => raf(() => { setTimeout(() => f(performance.now()), 70); });
  });
  await page.goto("/privacy");
  await expect.poll(() => sea(page), { timeout: 20_000 }).toBe("none");
  await page.goto("/apply"); // and it doesn't start again on the next page
  await expect(page.getByRole("button", { name: "Turn motion on" })).toBeVisible();
  expect(await sea(page)).toBe("none");
  await page.getByRole("button", { name: "Turn motion on" }).click();
  await expect.poll(() => sea(page)).toBe("live");
  await page.waitForTimeout(6000);
  expect(await sea(page)).toBe("live");
  await page.context().close();
});

test("with reduced motion nothing moves on any kind of page", async ({ browser }) => {
  test.slow();
  await setAdminPassword(ADMIN_PASSWORD);
  const id = await seedRequest("Stillwater");
  const booking = await bookingPage(browser);
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  const still = async (path: string) => {
    if (path) await page.goto(path);
    await page.mouse.move(200, 500);
    await page.mouse.move(700, 400, { steps: 6 });
    await page.waitForTimeout(250);
    expect(await sea(page), path).toBe("none");
    expect(await moving(page), path).toEqual([]);
    expect(await page.evaluate(() => document.querySelectorAll("main [style]").length), path).toBe(0);
    await expect(page.getByRole("button", { name: "Pause motion" })).toHaveCount(0);
  };
  for (const path of ["/", "/apply", "/apply/thanks?ref=S2S-0001", "/apply/not-eligible", "/privacy", booking, `/call/${id}/${"a".repeat(24)}`, "/admin"]) await still(path);
  await signInAdmin(page);
  for (const path of ["/admin", `/admin/requests/${id}`, "/admin/times", "/admin/meetings", "/admin/settings"]) await still(path);
  await page.context().close();
});

test("moving between pages keeps the same sea and never leaves anything behind", async ({ page }) => {
  await resetRateLimits();
  await page.goto("/");
  await expect.poll(() => sea(page)).toBe("live");
  await page.evaluate(() => { (window as unknown as { first: Element }).first = document.querySelector(".sea-back")!; });
  for (let i = 0; i < 3; i++) {
    await page.getByRole("main").getByRole("link", { name: "Request an interview" }).click();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
    await page.getByRole("link", { name: /Sprout2STEM/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Join Sprout2STEM" })).toBeVisible();
  }
  expect(await page.evaluate(() => document.querySelector(".sea-back") === (window as unknown as { first: Element }).first)).toBe(true);
  expect(await page.locator(".sea-back").count()).toBe(1);
  expect(await page.locator("canvas").count()).toBeLessThanOrEqual(4);
  await expect.poll(() => painted(page)).toBeGreaterThan(500);
});

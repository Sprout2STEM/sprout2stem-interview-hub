import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, DOMAIN, expectNoA11yViolations, fillDetails, seedRequest, setAdminPassword, signInAdmin, startForm } from "./helpers";

// The look agreed in Aakshat's review (GitHub issue 1): the main Sprout2STEM site's pixel sky and sea, a
// short home page, nothing cut off at common sizes, and almost nothing moving.
const SIZES = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1366, height: 768 },
  { name: "large desktop", width: 2560, height: 1300 },
  // A laptop zoomed to 200% and to 400% (WCAG 1.4.10 reflow).
  { name: "laptop at 200%", width: 683, height: 384 },
  { name: "laptop at 400%", width: 342, height: 192 },
];

/** Words and controls that stick out of the window, or are cut off by a box that hides its overflow. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,a,button,label,input,select,textarea,dt,dd,legend")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.width <= 1 || el.closest(".sr-only, [aria-hidden=true]") || r.right < 0) continue;
      const scroller = el.closest(".overflow-x-auto, .day-strip");
      if (!scroller && (r.left < -1 || r.right > window.innerWidth + 1)) bad.push(`outside the window: ${el.tagName} "${el.textContent?.trim().slice(0, 40)}"`);
      const s = getComputedStyle(el);
      if (s.overflowX !== "visible" && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 1) bad.push(`cut off: ${el.tagName} "${el.textContent?.trim().slice(0, 40)}"`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push(`the page scrolls sideways by ${document.documentElement.scrollWidth - window.innerWidth}px`);
    return bad;
  });

/** Animations still running once everything that plays once has finished. */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSAnimation).animationName ?? "transition"));

test("the home page is short, and the button and closing date show without scrolling", async ({ page }) => {
  for (const s of SIZES.slice(0, 4)) {
    await page.setViewportSize(s);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Join Sprout2STEM" })).toBeVisible();
    const button = page.getByRole("main").getByRole("link", { name: "Request an interview" });
    for (const el of [button, page.getByText(/^Requests close /), page.getByText("Ages 13 and up")]) {
      const box = (await el.boundingBox())!;
      expect(box.y + box.height, `below the first screen on a ${s.name}`).toBeLessThanOrEqual(s.height);
    }
    const screens = await page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);
    expect(screens, `screens tall on a ${s.name}`).toBeLessThan(s.width < 768 ? 5 : 3.5);
  }
});

test("nothing is cut off at any size, or when zoomed in", async ({ page }) => {
  test.slow();
  await page.goto("/");
  for (const path of ["/", "/apply", "/apply/thanks?ref=S2S-0001", "/apply/not-eligible", "/privacy", "/admin"]) {
    for (const s of SIZES) {
      await page.setViewportSize(s);
      await page.goto(path);
      expect(await cutOff(page), `${path} on a ${s.name}`).toEqual([]);
    }
  }
});

test("only the home page's sea moves, using transforms alone, and it holds still with reduced motion", async ({ page, browser }) => {
  await page.goto("/");
  await expect.poll(async () => new Set(await moving(page))).toEqual(new Set(["drift", "slide", "bob", "swim"]));
  const properties = await page.evaluate(() => {
    const props = new Set<string>();
    for (const a of document.getAnimations()) for (const k of (a.effect as KeyframeEffect).getKeyframes()) for (const p of Object.keys(k)) props.add(p);
    return [...props].filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p));
  });
  expect(properties).toEqual(["transform"]);
  for (const path of ["/apply", "/privacy", "/admin"]) {
    await page.goto(path);
    await expect.poll(() => moving(page), `moving on ${path}`).toEqual([]);
  }
  const still = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await still.goto("/");
  expect(await moving(still)).toEqual([]);
  await expect(still.getByRole("heading", { level: 1 })).toBeVisible();
  await still.context().close();
});

test("the home page is light: no canvas, no pictures to download, under 1.5 MB in all", async ({ page }) => {
  let bytes = 0;
  const kinds: string[] = [];
  page.on("response", async (r) => {
    // Browsers fetch the tab's icon as a picture, and Firefox fetches both of its versions.
    const icon = /^\/(icon\.svg|favicon\.ico|apple-icon\.png)$/.test(new URL(r.url()).pathname);
    if (!icon) kinds.push(r.request().resourceType());
    bytes += (await r.body().catch(() => Buffer.alloc(0))).length;
  });
  await page.goto("/", { waitUntil: "load" });
  await page.waitForTimeout(500);
  expect(await page.locator("canvas, video").count()).toBe(0);
  expect(kinds.filter((k) => k === "image").length, "no pictures but the tab icon").toBe(0);
  test.info().annotations.push({ type: "size", description: `${Math.round(bytes / 1024)} KB before compression` });
  expect(bytes).toBeLessThan(1_500_000);
});

test("everything on the home page can be reached and seen with the keyboard", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari's Tab key skips links unless the visitor turns that on");
  await page.goto("/");
  const seen: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const s = getComputedStyle(el);
      return { text: el.textContent?.trim() ?? "", ring: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2, tag: el.tagName };
    });
    if (at.tag !== "A") break;
    expect(at.ring, `focus ring on "${at.text}"`).toBe(true);
    seen.push(at.text);
  }
  expect(seen[0]).toBe("Skip to main content");
  expect(seen).toContain("Read the privacy notice");
  expect(seen.filter((t) => t === "Request an interview")).toHaveLength(2);
});

test("an applicant's progress shows where they are, before and after booking", async ({ page, browser }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await seedRequest("Tide");
  const applicant = await (await browser.newContext()).newPage();
  await startForm(applicant);
  await fillDetails(applicant, `tide.${Date.now()}@${DOMAIN}`);
  await applicant.getByRole("button", { name: "Send request" }).click();
  const progress = applicant.getByRole("list", { name: "Your progress" });
  await expect(progress.getByRole("listitem")).toHaveCount(4);
  await expect(progress.locator('[aria-current="step"]')).toContainText("Pick your time");
  await expect(progress.getByRole("listitem").first()).toContainText("done");
  await expect(progress.getByRole("listitem").last()).toContainText("still to come");
  await expectNoA11yViolations(applicant);
  await applicant.context().close();
});

import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, resetRateLimits, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

// Shared by the call browser tests: each window gets its own painted test picture and test tone
// (Edge's fake camera on Windows works in only one window at a time).
export const MEDIA = { permissions: ["camera", "microphone"] };

export const fakeCamera = () => {
  navigator.mediaDevices.getUserMedia = async (want?: MediaStreamConstraints) => {
    const tracks: MediaStreamTrack[] = [];
    if (want?.video) {
      const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
      const ctx = canvas.getContext("2d")!;
      let hue = 0;
      setInterval(() => {
        ctx.fillStyle = `hsl(${(hue += 7) % 360} 70% 50%)`;
        ctx.fillRect(0, 0, 320, 180);
      }, 100);
      tracks.push(...canvas.captureStream(10).getVideoTracks());
    }
    if (want?.audio) {
      const audio = new AudioContext();
      const tone = audio.createOscillator();
      const out = audio.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      tracks.push(...out.stream.getAudioTracks());
    }
    return new MediaStream(tracks);
  };
};

export async function withMedia(context: BrowserContext) {
  await context.addInitScript(fakeCamera);
}

export async function newWindow(browser: Browser): Promise<Page> {
  const context = await browser.newContext(MEDIA);
  await context.addInitScript(fakeCamera);
  return context.newPage();
}

/** The team starts an interview call on a new request and joins it; returns the applicant's link. */
export async function teamInCall(page: Page, firstName: string): Promise<{ requestId: string; link: string }> {
  await setAdminPassword(ADMIN_PASSWORD);
  const requestId = await seedRequest(firstName);
  await signInAdmin(page);
  await page.goto(`/admin/requests/${requestId}`);
  await page.getByRole("button", { name: "Start interview call" }).click();
  await expect(page).toHaveURL(/\/admin\/calls\/[0-9a-f-]{36}$/);
  await page.getByLabel("Your name").fill("Priya");
  await page.getByRole("button", { name: "Join now" }).click();
  await expect(page.getByText("Priya (you)")).toBeVisible();
  await page.getByRole("button", { name: "Call details" }).click();
  const link = await page.getByLabel("The applicant's link").inputValue();
  await page.getByRole("button", { name: "Close panel" }).click();
  return { requestId, link };
}

/** An applicant opens their link and asks to join; the team admits them. */
export async function applicantIn(browser: Browser, team: Page, link: string, firstName: string): Promise<Page> {
  const applicant = await newWindow(browser);
  await resetRateLimits();
  await applicant.goto(link);
  await applicant.getByRole("button", { name: "Ask to join" }).click();
  await expect(applicant.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  await team.getByRole("button", { name: "Admit" }).click();
  await seesVideoFrom(team, `${firstName} T.`);
  return applicant;
}

/** True once a tile shows moving video from the other browser. */
export async function seesVideoFrom(page: Page, name: string) {
  const tile = page.locator("figure", { has: page.getByText(name, { exact: true }) });
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await expect(tile.getByText("Connecting…")).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => tile.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
}

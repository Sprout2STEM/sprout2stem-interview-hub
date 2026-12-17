import type { Bee } from "@/lib/physics/garden";

// Shared by the hero (hero-life.tsx) and "Watch it grow" (cinema/grow-scene.tsx).
/** A small bee: striped body facing where it flies, a dark head, two flickering wings. */
export function drawBee(ctx: CanvasRenderingContext2D, bee: Bee, size: number, t: number) {
  const face = bee.vx >= 0 ? 1 : -1;
  const tilt = Math.max(-0.4, Math.min(0.4, bee.vy / 400));
  ctx.save();
  ctx.translate(bee.x, bee.y);
  ctx.scale(face, 1);
  ctx.rotate(tilt * face);
  const rx = size * 0.5, ry = size * 0.32;
  // Wings, flickering.
  const flap = 0.55 + 0.45 * Math.abs(Math.sin(t * 90));
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#eef6ff";
  ctx.beginPath(); ctx.ellipse(-rx * 0.1, -ry * 1.1, rx * 0.55, ry * 0.9 * flap, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(rx * 0.25, -ry * 1.05, rx * 0.45, ry * 0.75 * flap, 0.3, 0, Math.PI * 2); ctx.fill();
  // Body with stripes.
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = "#e3ad2e";
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
  ctx.fillStyle = "#2b1d0c";
  for (const sx of [-0.55, -0.1, 0.35]) ctx.fillRect(rx * sx, -ry, rx * 0.22, ry * 2);
  ctx.restore();
  ctx.fillStyle = "#1e150a";
  ctx.beginPath(); ctx.arc(rx * 0.95, -ry * 0.05, ry * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

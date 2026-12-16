"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { pendulumAtRest, stepPendulum, type Pendulum } from "@/lib/physics/motion";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * The department cards as hanging seed packets (brainstorm #18–20): each card hangs from its top
 * edge, so brushing past swings it the way the pointer is going (a pendulum, src/lib/physics/motion.ts)
 * and it rocks back; while one is hovered its neighbours shift a few pixels away on springs; and a
 * pointer rushing past makes the pressed-leaf icons (.specimen) flutter. A tap swings a card on touch
 * screens. One small loop that sleeps when everything is still; nothing with reduced motion. The
 * 3D tilt (springs.tsx) stays; these use the separate `rotate` and `translate` properties.
 */
export function PacketGrid({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const items = Array.from(list.children) as HTMLElement[];
    const icons = items.map((li) => li.querySelector<HTMLElement>(".specimen"));
    const swing: Pendulum[] = items.map(() => ({ angle: 0, speed: 0 }));
    const jx: SpringState[] = items.map(() => ({ x: 0, v: 0 }));
    const jy: SpringState[] = items.map(() => ({ x: 0, v: 0 }));
    const flutter: SpringState[] = items.map(() => ({ x: 0, v: 0 }));
    const kicks = items.map(() => 0);
    let hovered = -1;
    let frame = 0, last = 0;
    let px = 0, py = 0, pvx = 0, pt = 0;

    const centre = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    };
    const targets = () => {
      if (hovered < 0) return items.map(() => ({ x: 0, y: 0 }));
      const c = centre(items[hovered]!);
      return items.map((li, i) => {
        if (i === hovered) return { x: 0, y: 0 };
        const n = centre(li);
        const dx = n.x - c.x, dy = n.y - c.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > Math.max(c.w, c.h) * 1.7) return { x: 0, y: 0 };
        return { x: (dx / d) * 8, y: (dy / d) * 8 };
      });
    };
    let goals = targets();

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
      last = now;
      let busy = false;
      items.forEach((li, i) => {
        swing[i] = stepPendulum(swing[i]!, dt, 0, kicks[i]!, { hz: 1.1, damping: 0.16, max: 5 });
        kicks[i] = 0;
        jx[i] = stepSpringWith(jx[i]!, goals[i]!.x, dt, 170, 0.7);
        jy[i] = stepSpringWith(jy[i]!, goals[i]!.y, dt, 170, 0.7);
        flutter[i] = stepSpringWith(flutter[i]!, 0, dt, 260, 0.12);
        li.style.setProperty("rotate", `${(-swing[i]!.angle).toFixed(2)}deg`);
        li.style.setProperty("translate", `${jx[i]!.x.toFixed(2)}px ${jy[i]!.x.toFixed(2)}px`);
        icons[i]?.style.setProperty("rotate", `${Math.max(-22, Math.min(22, flutter[i]!.x)).toFixed(2)}deg`);
        if (!pendulumAtRest(swing[i]!) || !settled(jx[i]!, goals[i]!.x, 0.05) || !settled(jy[i]!, goals[i]!.y, 0.05) || !settled(flutter[i]!, 0, 0.05)) busy = true;
      });
      list.dataset.moving = busy ? "true" : "false";
      frame = busy ? requestAnimationFrame(tick) : 0;
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame && !reduce.matches) frame = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduce.matches) return;
      const now = performance.now();
      const dt = Math.max(1, now - pt) / 1000;
      if (pt && dt < 0.2) pvx += ((e.clientX - px) / dt - pvx) * 0.4;
      const speed = pt && dt < 0.2 ? Math.hypot(e.clientX - px, e.clientY - py) / dt : 0;
      px = e.clientX;
      py = e.clientY;
      pt = now;
      // A pointer rushing past makes the nearby leaf icons flutter.
      if (speed > 600) {
        icons.forEach((icon, i) => {
          if (!icon) return;
          const c = centre(icon);
          if (Math.hypot(c.x - px, c.y - py) < 140) {
            flutter[i] = { x: flutter[i]!.x, v: flutter[i]!.v + Math.sign(pvx || 1) * Math.min(320, speed * 0.18) };
            wake();
          }
        });
      }
    };
    const enter = (i: number) => (e: PointerEvent) => {
      if (reduce.matches || e.pointerType !== "mouse") return;
      // Brushing past swings the packet the way the pointer is going.
      kicks[i] = kicks[i]! + Math.sign(pvx || 1) * Math.min(70, 12 + Math.abs(pvx) * 0.03);
      hovered = i;
      goals = targets();
      list.dataset.hovered = String(i);
      wake();
    };
    const leave = (i: number) => () => {
      if (hovered === i) {
        hovered = -1;
        goals = targets();
        delete list.dataset.hovered;
        wake();
      }
    };
    const tap = (i: number) => (e: PointerEvent) => {
      if (reduce.matches || e.pointerType === "mouse") return;
      kicks[i] = kicks[i]! + 30;
      wake();
    };
    const handlers = items.map((li, i) => {
      const h = { enter: enter(i), leave: leave(i), tap: tap(i) };
      li.addEventListener("pointerenter", h.enter);
      li.addEventListener("pointerleave", h.leave);
      li.addEventListener("pointerdown", h.tap);
      return h;
    });
    window.addEventListener("pointermove", onMove, { passive: true });
    const clear = () => {
      items.forEach((li, i) => {
        li.style.removeProperty("rotate");
        li.style.removeProperty("translate");
        icons[i]?.style.removeProperty("rotate");
      });
    };
    reduce.addEventListener("change", clear);
    return () => {
      cancelAnimationFrame(frame);
      items.forEach((li, i) => {
        li.removeEventListener("pointerenter", handlers[i]!.enter);
        li.removeEventListener("pointerleave", handlers[i]!.leave);
        li.removeEventListener("pointerdown", handlers[i]!.tap);
      });
      window.removeEventListener("pointermove", onMove);
      reduce.removeEventListener("change", clear);
    };
  }, []);

  return (
    <ul ref={ref} className={className}>
      {children}
    </ul>
  );
}

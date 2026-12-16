"use client";

import { useEffect, useRef, type RefObject } from "react";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * The request form's plant (physics part 3, #21): a leaf for each required answer filled in (the
 * fields marked `data-grow`), the stem lengthening on a spring and each leaf unfurling with a little
 * overshoot; when everything is filled in, a flower opens at the top. Emptying an answer folds a
 * leaf away again. Decorative; nothing moves with reduced motion (the plant is drawn as it stands).
 */
const SLOTS = 12;
const leafY = (i: number) => 80 - (i + 1) * 5.2;

function filled(form: HTMLFormElement): { done: number; total: number } {
  const items = Array.from(form.querySelectorAll<HTMLElement>("[data-grow]"));
  let done = 0;
  for (const el of items) {
    if (el instanceof HTMLFieldSetElement) {
      if (el.querySelector("input:checked")) done++;
    } else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (el.checked) done++;
    } else if ("value" in el && String((el as HTMLInputElement).value).trim() !== "") done++;
  }
  return { done, total: items.length };
}

export function FormGrowth({ formRef }: { formRef: RefObject<HTMLFormElement | null> }) {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const form = formRef.current;
    const plant = svg.current;
    if (!form || !plant) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stem = plant.querySelector<SVGPathElement>(".fp-stem")!;
    const leaves = Array.from(plant.querySelectorAll<SVGPathElement>(".fp-leaf"));
    const bloom = plant.querySelector<SVGGElement>(".fp-bloom")!;
    let stemS: SpringState = { x: 0, v: 0 };
    const leafS: SpringState[] = leaves.map(() => ({ x: 0, v: 0 }));
    let bloomS: SpringState = { x: 0, v: 0 };
    let goal = { stem: 0, leaves: 0, bloom: 0 };
    let frame = 0, last = 0;

    const paint = () => {
      stem.style.setProperty("stroke-dashoffset", (1 - Math.max(0, Math.min(1, stemS.x))).toFixed(4));
      leaves.forEach((leaf, i) => leaf.style.setProperty("scale", Math.max(0, leafS[i]!.x).toFixed(3)));
      bloom.style.setProperty("scale", Math.max(0, bloomS.x).toFixed(3));
    };
    const measure = () => {
      const { done, total } = filled(form);
      const shown = total ? Math.round((done / total) * SLOTS) : 0;
      goal = { stem: total ? 0.12 + 0.88 * (done / total) : 0.12, leaves: shown, bloom: total > 0 && done === total ? 1 : 0 };
      plant.dataset.grown = String(shown);
      plant.dataset.bloom = goal.bloom ? "true" : "false";
    };
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
      last = now;
      stemS = stepSpringWith(stemS, goal.stem, dt, 90, 0.7);
      leafS.forEach((s, i) => (leafS[i] = stepSpringWith(s, i < goal.leaves ? 1 : 0, dt, 200, 0.4)));
      bloomS = stepSpringWith(bloomS, goal.bloom, dt, 160, 0.4);
      paint();
      const still = settled(stemS, goal.stem, 0.002) && settled(bloomS, goal.bloom, 0.005) && leafS.every((s, i) => settled(s, i < goal.leaves ? 1 : 0, 0.005));
      frame = still ? 0 : requestAnimationFrame(tick);
      if (!frame) last = 0;
    };
    const update = () => {
      measure();
      if (reduce.matches) {
        stemS = { x: goal.stem, v: 0 };
        leafS.forEach((_, i) => (leafS[i] = { x: i < goal.leaves ? 1 : 0, v: 0 }));
        bloomS = { x: goal.bloom, v: 0 };
        paint();
      } else if (!frame) frame = requestAnimationFrame(tick);
    };
    update();
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    // The department's own questions come and go with the department.
    const mo = new MutationObserver(update);
    mo.observe(form, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
      mo.disconnect();
    };
  }, [formRef]);

  return (
    <svg ref={svg} viewBox="0 0 52 88" aria-hidden="true" focusable="false" className="form-plant" data-grown="0">
      <path className="fp-stem" pathLength={1} d="M26 86 C24 66 28 46 26 16" />
      {Array.from({ length: SLOTS }, (_, i) => {
        const y = leafY(i);
        return i % 2 === 0
          ? <path key={i} className="fp-leaf left" d={`M26 ${y} C22 ${y - 1} 17 ${y - 4} 14.5 ${y - 9} C19 ${y - 9} 24 ${y - 6} 26 ${y}Z`} />
          : <path key={i} className="fp-leaf right" d={`M26 ${y} C30 ${y - 1} 35 ${y - 4} 37.5 ${y - 9} C33 ${y - 9} 28 ${y - 6} 26 ${y}Z`} />;
      })}
      <g className="fp-bloom">
        {[0, 72, 144, 216, 288].map((a) => (
          <circle key={a} cx={26 + 5.5 * Math.cos(((a - 90) * Math.PI) / 180)} cy={12 + 5.5 * Math.sin(((a - 90) * Math.PI) / 180)} r="4.6" fill="#f4c542" />
        ))}
        <circle cx="26" cy="12" r="3.4" fill="#c78f17" />
      </g>
    </svg>
  );
}

/**
 * Ticking a box or choosing an option drops a seed into it (#23): it falls, bounces lower each time
 * (the bounce curve in globals.css) and fades. For the forms inside `[data-seeds]`; none with reduced motion.
 */
export function SeedDrops() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: Event) => {
      const input = e.target;
      if (reduce.matches || !(input instanceof HTMLInputElement) || !input.checked) return;
      if (input.type !== "checkbox" && input.type !== "radio") return;
      if (!input.closest("[data-seeds]")) return;
      const host = input.parentElement;
      if (!host) return;
      host.classList.add("seed-host");
      const hr = host.getBoundingClientRect();
      const ir = input.getBoundingClientRect();
      const seed = document.createElement("span");
      seed.className = "seed-drop";
      seed.setAttribute("aria-hidden", "true");
      seed.style.setProperty("--sx", `${(ir.left + ir.width / 2 - hr.left).toFixed(1)}px`);
      seed.style.setProperty("--sy", `${(ir.top + ir.height / 2 - hr.top).toFixed(1)}px`);
      host.append(seed);
      const remove = () => seed.remove();
      seed.addEventListener("animationend", (ev) => { if (ev.animationName === "seed-fade") remove(); });
      window.setTimeout(remove, 2000);
    };
    document.addEventListener("change", onChange);
    return () => document.removeEventListener("change", onChange);
  }, []);
  return null;
}

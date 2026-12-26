"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { startSea, type SeaEngine } from "./engine";
import { motionOn, onMotionChange } from "@/lib/sea/motion";

/**
 * The living sea behind every page (engine.ts does the work). Nothing here is content: with motion off,
 * without scripts, or if the canvas can't start, the page is the same page, just still.
 */
export function LivingSea() {
  const on = useSyncExternalStore(onMotionChange, motionOn, () => false);
  const pathname = usePathname();
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const gauge = useRef<HTMLDivElement>(null);
  const engine = useRef<SeaEngine | null>(null);
  const at = useRef(pathname);

  useEffect(() => {
    document.documentElement.dataset.motion = on ? "on" : "off";
    if (!on || !back.current || !front.current) return;
    const sea = startSea(back.current, front.current, gauge.current);
    engine.current = sea;
    return () => {
      engine.current = null;
      sea?.stop();
    };
  }, [on]);

  // A new page: the water surges and everything on it rises on the swell.
  useEffect(() => {
    if (at.current === pathname) return;
    at.current = pathname;
    engine.current?.surge();
  }, [pathname]);

  return (
    <div data-sea-own aria-hidden="true">
      <canvas ref={back} className="sea-back" />
      <canvas ref={front} className="sea-front" hidden />
      <div ref={gauge} className="depth"><i /><b>0.0 m</b></div>
    </div>
  );
}

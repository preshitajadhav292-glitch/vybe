"use client";
import { useEffect, useRef } from "react";
import { currentLevel, usePlayer } from "@/lib/player";

/** A ribbon of bars that breathes with the demo audio. With Apple Music the signal isn't accessible, so it moves decoratively. */
export function Visualizer({ hue = 265, className }: { hue?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playing = usePlayer((s) => s.playing);
  useEffect(() => {
    const c = ref.current, g = c?.getContext("2d"); if (!c || !g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, energy = 0;
    const draw = (t: number) => {
      const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
      const real = currentLevel();
      energy += ((playing ? (real ?? 0.45) : 0.04) - energy) * 0.15;
      const n = Math.max(24, Math.floor(c.clientWidth / 9)), bw = w / n;
      for (let i = 0; i < n; i++) {
        const wave = 0.5 + 0.5 * Math.sin(t / 260 + i * 0.55) * Math.sin(t / 610 + i * 0.21), v = Math.max(0.04, energy * (0.25 + wave) * Math.sin((Math.PI * (i + 0.5)) / n));
        const bh = Math.min(h, v * h * 1.3);
        g.fillStyle = `hsl(${hue + (i / n) * 60} 85% 72% / ${0.35 + v * 0.65})`;
        g.beginPath(); g.roundRect(i * bw + bw * 0.25, (h - bh) / 2, bw * 0.5, bh, bw); g.fill();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [playing, hue]);
  return <canvas ref={ref} aria-hidden className={className} />;
}

import { useEffect, useRef } from "react";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

// Each level has a recognizable silhouette even when motion is disabled.
const waves = {
  minimal: { cycles: 3, peak: 11, bars: [3, 3, 5, 7, 4, 9, 6, 4, 5, 3, 3] },
  low:     { cycles: 4, peak: 15, bars: [3, 4, 6, 10, 6, 13, 8, 5, 7, 4, 3] },
  medium:  { cycles: 5, peak: 18, bars: [3, 6, 9, 7, 13, 17, 9, 12, 8, 5, 3] },
  high:    { cycles: 6, peak: 22, bars: [4, 7, 12, 8, 16, 20, 11, 15, 9, 6, 4] },
  xhigh:   { cycles: 7, peak: 25, bars: [4, 9, 15, 11, 18, 23, 13, 19, 12, 8, 5] },
  max:     { cycles: 8, peak: 28, bars: [5, 11, 18, 13, 20, 26, 15, 22, 16, 11, 6] },
} satisfies Record<Exclude<ThinkingLevel, "off">, { cycles: number; peak: number; bars: number[] }>;

// Precompute a seamless loop for the selected glyph. The browser animates
// only transforms, without per-frame React updates or layout reads.
function waveFrames(wave: typeof waves[keyof typeof waves], index: number): Keyframe[] {
  const phase = (index - 5) * 0.91;
  const envelope = Math.sin(Math.PI * (index + 0.55) / 11.1);
  const height = wave.bars[index];
  return Array.from({ length: 145 }, (_, frame) => {
    const t = 2 * Math.PI * frame / 144;
    const main = Math.sin(t * wave.cycles - phase);
    const ripple = Math.sin(t * (wave.cycles + 3) + index * 1.94);
    const pulse = Math.cos(t * 2 - phase * 0.33);
    const power = 0.6 + 0.23 * main + 0.11 * ripple + 0.06 * pulse;
    const target = 2.8 + (wave.peak - 2.8) * envelope * power;
    return { transform: `scaleY(${0.18 + 0.82 * target / height})` };
  });
}

export function ReasoningWave({ level, active }: { level: ThinkingLevel; active: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const wave = level === "off" ? null : waves[level];

  useEffect(() => {
    const node = ref.current;
    if (!node || !active || !wave || !node.animate) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let animations: Animation[] = [];
    function stop() {
      for (const animation of animations) animation.cancel();
      animations = [];
    }
    const update = () => {
      if (reduce.matches) return stop();
      if (document.hidden) {
        for (const animation of animations) animation.pause();
      } else if (animations.length) {
        for (const animation of animations) animation.play();
      } else {
        animations = Array.from(node.children, (bar, index) =>
          bar.animate(waveFrames(wave, index), { duration: 6200, iterations: Infinity }));
      }
    };
    update();
    reduce.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      reduce.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      stop();
    };
  }, [active, wave]);

  return <span ref={ref} className="model-reasoning-wave" aria-hidden="true">
    {wave ? wave.bars.map((height, i) => <i key={i} style={{ height }} />) : <i className="model-reasoning-line" />}
  </span>;
}

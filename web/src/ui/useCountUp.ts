/**
 * A number that counts up to its value when it first shows, easing out, so a page's headline numbers arrive rather
 * than appear. With reduced motion, it is the value at once.
 */

import { useEffect, useState } from "preact/hooks";

const COUNT_MS = 1100;
const EASE_POWER = 3;

function prefersStillness(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `value` as it counts up from 0 over about a second (the value itself under reduced motion). */
export function useCountUp(value: number): number {
  const [shown, setShown] = useState(() => (prefersStillness() ? value : 0));
  useEffect(() => {
    if (prefersStillness()) {
      setShown(value);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const done = Math.min(1, (now - began) / COUNT_MS);
      setShown(value * (1 - (1 - done) ** EASE_POWER));
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

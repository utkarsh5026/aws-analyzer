/**
 * A number that counts up to its value when it first shows, easing out, so a page's headline numbers arrive rather
 * than appear. When the value changes later, as a live one does every few seconds, it moves on from the number shown,
 * never back through 0. With reduced motion, it is the value at once.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { prefersStillness } from "./stillness";

const COUNT_MS = 1100;
const EASE_POWER = 3;

/** `value` as it's reached over about a second from the number shown, 0 at first (at once under reduced motion). */
export function useCountUp(value: number): number {
  const [shown, setShown] = useState(() => (prefersStillness() ? value : 0));
  const latest = useRef(shown);
  useEffect(() => {
    const show = (number: number) => {
      latest.current = number;
      setShown(number);
    };
    if (prefersStillness()) {
      show(value);
      return;
    }
    const from = latest.current;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const done = Math.min(1, Math.max(0, (now - began) / COUNT_MS));
      show(value - (value - from) * (1 - done) ** EASE_POWER);
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

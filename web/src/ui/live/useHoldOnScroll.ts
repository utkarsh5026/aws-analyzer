/** A live list that holds itself still once it's scrolled into, so new lines don't push away the one being read. */

import type { RefObject } from "preact";
import { useEffect } from "preact/hooks";
import type { Paused } from "../Pause";

/** How far under the page's top, in pixels, a list's top goes before it counts as scrolled into. */
const SCROLLED_INTO_BELOW = 100;

/**
 * Holds `paused` when `list` is scrolled past its top while Live runs. Answers what the button does instead of
 * `toggle`: going on brings the list's top back first, or it would hold itself again.
 */
export function useHoldOnScroll<T>(
  list: RefObject<HTMLElement | null>,
  paused: Paused<T>,
  isLive: boolean,
): () => void {
  const { isPaused, hold, toggle } = paused;
  useEffect(() => {
    if (!isLive || isPaused) return;
    const look = () => {
      const top = list.current?.getBoundingClientRect().top ?? SCROLLED_INTO_BELOW;
      if (top < SCROLLED_INTO_BELOW) hold();
    };
    document.addEventListener("scroll", look, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", look, { capture: true });
  }, [isLive, isPaused, hold]);
  return () => {
    const top = list.current?.getBoundingClientRect().top ?? SCROLLED_INTO_BELOW;
    if (isPaused && top < SCROLLED_INTO_BELOW) list.current?.scrollIntoView({ block: "start" });
    toggle();
  };
}

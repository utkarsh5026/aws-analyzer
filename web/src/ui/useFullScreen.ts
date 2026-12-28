/**
 * A part of the page shown over the whole window and back, in place: the element is never moved or drawn anew, so what's
 * going on in it (a replay, a zoom, a pick) goes on. It becomes a manual popover while it's full, because the browser's
 * top layer is above the app's bar and out of reach of a sticky or animated parent, which would hold a fixed box. Esc
 * leaves, and the page is scrolled to where it was.
 */

import type { RefObject } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";

const ESCAPE = "Escape";

/** What the part wears while it's full, in place of its own border and padding. */
export const FULL_WINDOW = [
  "aa-full-window tw:fixed tw:inset-0 tw:z-60 tw:w-full tw:h-full tw:max-w-none tw:max-h-none tw:m-0 tw:border-0",
  "tw:py-3.5 tw:px-4.5 tw:overflow-hidden tw:bg-page tw:text-ink",
].join(" ");

export interface FullScreen {
  isFull: boolean;
  toggle: () => void;
}

export function useFullScreen(part: RefObject<HTMLElement | null>): FullScreen {
  const [isFull, setIsFull] = useState(false);
  useLayoutEffect(() => {
    const element = part.current;
    if (!isFull || !element) return;
    const scrolledTo = window.scrollY;
    if (typeof element.showPopover === "function") {
      element.setAttribute("popover", "manual");
      element.showPopover();
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ESCAPE || event.defaultPrevented) return;
      event.preventDefault();
      setIsFull(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      element.removeAttribute("popover");
      window.scrollTo({ top: scrolledTo, behavior: "instant" });
    };
  }, [isFull]);
  return { isFull, toggle: () => setIsFull((now) => !now) };
}

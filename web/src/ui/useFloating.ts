/**
 * Floats an open menu's box over the whole page, by its button: in the browser's top layer, so no panel round it cuts it
 * off or covers it, as it never did a <select>'s list. The box is drawn inside its holder, the element it opens from,
 * and follows it as the page scrolls.
 */

import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";
import { menuPlace } from "../lib/menu";

/** What a floating box needs instead of a popover's own style. */
export const FLOATING =
  "tw:[&:is(html_*)]:fixed tw:m-0 tw:[inset:auto] tw:text-ink tw:overflow-y-auto tw:[scrollbar-width:thin]";

function place(box: HTMLElement): void {
  const holder = box.parentElement;
  if (!holder) return;
  const scrolled = box.scrollTop;
  box.style.maxHeight = "";
  box.style.minWidth = `${holder.offsetWidth}px`;
  const size = { width: box.offsetWidth, height: box.offsetHeight };
  const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
  const { left, top, height } = menuPlace(holder.getBoundingClientRect(), size, view);
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.maxHeight = `${height}px`;
  box.scrollTop = scrolled;
}

/** Shows `box` (a popover="manual") for as long as its component is drawn. Call it before what focuses inside
 * it. The box is placed again each time it's drawn, since a search narrows it. */
export function useFloating(box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const shown = box.current;
    if (!shown) return;
    if (typeof shown.showPopover === "function") shown.showPopover();
    const moved = (event: Event) => {
      if (!shown.contains(event.target as Node)) place(shown);
    };
    const resized = () => place(shown);
    document.addEventListener("scroll", moved, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", resized);
    };
  }, []);
  useLayoutEffect(() => {
    if (box.current) place(box.current);
  });
}

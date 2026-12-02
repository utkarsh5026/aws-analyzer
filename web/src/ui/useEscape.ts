/**
 * Esc closes what's open: a side panel's listener on the document, added before the browser paints (a layout effect)
 * and once for as long as the panel is open, so an Esc pressed the moment it appears, or between two renders, is never
 * lost. The latest `onEscape` is read through a ref, so a new function each render doesn't add the listener again. An
 * Esc something else already took (the code editor's search panel closing) is left to it.
 */

import { useLayoutEffect, useRef } from "preact/hooks";

const ESCAPE = "Escape";

/** Calls `onEscape` when Esc is pressed anywhere on the page, while the component that calls this is drawn. */
export function useEscape(onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useLayoutEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key === ESCAPE && !event.defaultPrevented) latest.current();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, []);
}

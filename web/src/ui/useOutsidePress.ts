/** Closes what's open (a popup, a picker's list) on a press anywhere outside its box. */

import { useLayoutEffect, useRef } from "preact/hooks";

/**
 * Calls `onOutside` on a press outside `box` while it's open. It listens from the moment the box is drawn (a layout
 * effect): an ordinary effect starts a little later, and a quick press before it would leave the box open.
 */
export function useOutsidePress(box: { current: HTMLElement | null }, isOpen: boolean, onOutside: () => void): void {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useLayoutEffect(() => {
    if (!isOpen) return;
    const pressed = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("pointerdown", pressed);
    return () => document.removeEventListener("pointerdown", pressed);
  }, [isOpen, box]);
}

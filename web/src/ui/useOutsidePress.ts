/** Closes what's open (a popup, a picker's list) on a press anywhere outside its box. */

import { useEffect, useRef } from "preact/hooks";

/** Calls `onOutside` on a press outside `box` while it's open. */
export function useOutsidePress(box: { current: HTMLElement | null }, isOpen: boolean, onOutside: () => void): void {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    if (!isOpen) return;
    const pressed = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("pointerdown", pressed);
    return () => document.removeEventListener("pointerdown", pressed);
  }, [isOpen, box]);
}

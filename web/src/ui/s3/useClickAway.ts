/**
 * Closes a menu or panel when the pointer goes down outside it, or on Escape.
 */

import { useEffect } from "preact/hooks";

export function useClickAway(box: { current: HTMLElement | null }, isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const away = (event: Event) => {
      if (box.current && !box.current.contains(event.target as Node)) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);
}

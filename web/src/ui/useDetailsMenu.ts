/**
 * A `<details>` used as a menu in the bar (the open tabs, the commands running) closes the way a menu does: on a press
 * anywhere outside it, and on Esc. A `<details>` only closes by its own summary, so without this the list stays over
 * the page until it's clicked again.
 */

import { useEffect, useRef } from "preact/hooks";

const ESCAPE = "Escape";

/** The ref to put on the `<details>`: while it's open, a press outside it or Esc closes it. */
export function useDetailsMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const pressed = (event: PointerEvent) => {
      const details = menu.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    const keyed = (event: KeyboardEvent) => {
      const details = menu.current;
      if (event.key !== ESCAPE || event.defaultPrevented || !details?.open) return;
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", pressed);
    document.addEventListener("keydown", keyed);
    return () => {
      document.removeEventListener("pointerdown", pressed);
      document.removeEventListener("keydown", keyed);
    };
  }, []);
  return menu;
}

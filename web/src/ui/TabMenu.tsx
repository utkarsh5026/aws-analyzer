/**
 * The menu a right-click on a tab, or on a group's chip, opens at the pointer: a list of buttons (Close, Close others,
 * Close all Lambda tabs...). One open at a time, held in `menu`; a click elsewhere, Escape, scrolling or resizing
 * closes it, and the arrow keys move between its buttons.
 */

import { signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

const EDGE = 8;

export type MenuItem =
  | { divider: true }
  | { divider?: false; label: string; act: () => void; keys?: string; disabled?: boolean; danger?: boolean };

interface OpenMenu {
  x: number;
  y: number;
  items: MenuItem[];
  label: string;
}

const menu = signal<OpenMenu | null>(null);

/** Opens the menu at a point on the screen, in place of any menu already open. */
export function openMenu(spot: { x: number; y: number }, items: MenuItem[], label: string) {
  menu.value = { ...spot, items, label };
}

function closeMenu() {
  menu.value = null;
}

function buttonsOf(box: HTMLElement | null): HTMLButtonElement[] {
  return box ? [...box.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")] : [];
}

/** Moves the focus to the next or the previous button, round the ends. */
function stepFocus(box: HTMLElement | null, step: number) {
  const buttons = buttonsOf(box);
  const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[(now + step + buttons.length) % buttons.length]?.focus();
}

export function TabMenu() {
  const box = useRef<HTMLDivElement>(null);
  const open = menu.value;

  useLayoutEffect(() => {
    const element = box.current;
    if (!open || !element) return;
    const size = element.getBoundingClientRect();
    element.style.left = `${Math.max(EDGE, Math.min(open.x, innerWidth - size.width - EDGE))}px`;
    element.style.top = `${Math.max(EDGE, Math.min(open.y, innerHeight - size.height - EDGE))}px`;
    buttonsOf(element)[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) closeMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        stepFocus(box.current, event.key === "ArrowDown" ? 1 : -1);
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div ref={box} class="aa-menu" role="menu" aria-label={open.label}>
      {open.items.map((item, index) =>
        item.divider ? (
          <hr key={`divider-${index}`} />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            class={item.danger ? "aa-bad" : undefined}
            disabled={item.disabled}
            onClick={() => {
              closeMenu();
              item.act();
            }}
          >
            <span>{item.label}</span>
            {item.keys ? <kbd>{item.keys}</kbd> : null}
          </button>
        ),
      )}
    </div>
  );
}

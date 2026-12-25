/**
 * The menu a right-click on a tab, a group's chip or a line of the S3 browser opens at the pointer: a list of buttons
 * (Close, Close others, Open in new tab...). One open at a time, held in `menu`; a click elsewhere, Escape, resizing or
 * the person scrolling closes it (not the page scrolling itself, as the tab strip and live lists do), and the arrow keys
 * move between its buttons.
 */

import { signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

const MENU = [
  "aa-menu tw:fixed tw:z-40 tw:min-w-[240px] tw:p-[5px] tw:border tw:border-line tw:rounded-[10px]",
  "tw:bg-surface tw:[box-shadow:0_10px_28px_rgba(43,38,34,.16)] tw:text-[.85rem]",
  "tw:[:root[data-theme='dark']_&]:[box-shadow:0_10px_28px_rgba(0,0,0,.45)] tw:[&_button]:flex",
  "tw:[&_button]:items-center tw:[&_button]:gap-2.5 tw:[&_button]:w-full tw:[&_button]:py-1.5",
  "tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:rounded-md tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:inherit] tw:[&_button]:text-left",
  "tw:[&_button]:cursor-pointer tw:[&_button:is(:hover,:focus-visible):not(:disabled)]:bg-paper-2",
  "tw:[&_button:is(:hover,:focus-visible):not(:disabled)]:[outline:none]",
  "tw:[&_button:disabled]:text-muted tw:[&_button:disabled]:opacity-60",
  "tw:[&_button:disabled]:cursor-default tw:[&_button.aa-bad]:text-bad tw:[&_kbd]:ml-auto",
  "tw:[&_kbd]:text-muted tw:[&_kbd]:[font:.74rem_var(--mono)] tw:[&_hr]:my-1 tw:[&_hr]:mx-0.5",
  "tw:[&_hr]:border-0 tw:[&_hr]:border-t tw:[&_hr]:border-t-line",
].join(" ");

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

/** Where a menu opens: at the pointer, or under the element when a key opened it. */
export function menuSpot(event: MouseEvent): { x: number; y: number } {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: box.left, y: box.bottom };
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
    window.addEventListener("wheel", closeMenu, { capture: true, passive: true });
    window.addEventListener("touchmove", closeMenu, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("wheel", closeMenu, true);
      window.removeEventListener("touchmove", closeMenu, true);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div ref={box} class={MENU} role="menu" aria-label={open.label}>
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

/**
 * What the Chat page keeps out of the way until it's asked for: a button that opens a small box over the page (the
 * settings, what comes back, the history). Esc, a press outside or the button again closes it, and Esc closes only
 * it, not the sources beside the chat.
 */

import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { useOutsidePress } from "../useOutsidePress";

/** A small box over the page: its border, corners and shadow. */
export const POP = [
  "tw:absolute tw:z-30 tw:border tw:border-line-2 tw:rounded-[14px] tw:bg-surface",
  "tw:[box-shadow:0_18px_44px_-14px_rgba(20,16,12,.38)] tw:motion-safe:[animation:aa-rise_.16s_ease-out]",
].join(" ");
/** A button in the question box's row. */
export const BOX_BUTTON = [
  "tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:py-0 tw:px-2.5 tw:border-0 tw:rounded-[9px] tw:[background:none]",
  "tw:font-sans tw:text-[.85rem] tw:text-ink tw:whitespace-nowrap tw:cursor-pointer",
  "tw:[transition:background-color_.12s_ease] tw:motion-reduce:[transition:none]",
  "tw:[&:hover:not(:disabled)]:bg-paper-2 tw:[&[aria-expanded=true]]:bg-paper-2",
  "tw:disabled:cursor-default tw:disabled:opacity-75",
].join(" ");

const ESCAPE = "Escape";

interface PopupProps {
  /** The button's name for a screen reader, when its face doesn't say it. */
  label?: string;
  hint: string;
  face: ComponentChildren;
  buttonClass: string;
  /** Where the box opens and how wide it is. */
  boxClass: string;
  /** The box's own name. */
  title: string;
  /** Whether it holds a menu, which names itself. */
  isMenu?: boolean;
  /** Whether the box is placed against what holds the button rather than the button. */
  isLoose?: boolean;
  children: (close: () => void) => ComponentChildren;
}

export function Popup(props: PopupProps) {
  const { label, hint, face, buttonClass, boxClass, title, isMenu = false, isLoose = false, children } = props;
  const [isOpen, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  useOutsidePress(holder, isOpen, () => setOpen(false));
  useLayoutEffect(() => {
    if (!isOpen) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== ESCAPE) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("keydown", pressed, true);
    return () => document.removeEventListener("keydown", pressed, true);
  }, [isOpen]);
  const named = isMenu ? {} : { role: "dialog" as const, "aria-label": title };
  return (
    <div ref={holder} class={isLoose ? "" : "tw:relative"}>
      <button
        ref={button}
        type="button"
        class={buttonClass}
        aria-label={label}
        aria-haspopup={isMenu ? "menu" : "dialog"}
        aria-expanded={isOpen}
        title={hint}
        onClick={() => setOpen(!isOpen)}
      >
        {face}
      </button>
      {isOpen ? (
        <div class={`${POP} ${boxClass}`} {...named}>
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

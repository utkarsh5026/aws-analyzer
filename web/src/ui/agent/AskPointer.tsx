/**
 * Asking about a row by pointing at it, while the agent's panel is open. Any element with `askable(...)` on it can be
 * asked about: the pointer on one (or the keyboard inside it) shows a small button at its right edge, and with "Point at
 * something" on, the row is outlined and a click anywhere on it picks it (Escape stops). What's picked becomes a tag in
 * the question box. It also lights the rows a citation in an answer is about. One component for the whole page, so a
 * row only has to say what it is.
 */

import { MessageCirclePlus } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { type Askable, readAskable } from "../../lib/onScreen";
import { Icon } from "../Icon";
import { askAbout, isPointing, litThings } from "./onScreen";

const ROW = "[data-ask]";
const LIT = "data-ask-lit";
const BUTTON = [
  "aa-ask-point tw:fixed tw:z-20 tw:flex tw:items-center tw:gap-0 tw:h-7 tw:px-1.5 tw:rounded-md tw:border-0",
  "tw:bg-ink tw:text-surface tw:cursor-pointer tw:[transform:translate(50%,-50%)]",
  "tw:[&:is(html_*)]:text-[.82rem] tw:[&:is(html_*)]:font-medium tw:whitespace-nowrap",
  "tw:[&_span]:max-w-0 tw:[&_span]:overflow-hidden tw:[&_span]:[transition:max-width_.18s_ease]",
  "tw:hover:[&_span]:max-w-52 tw:focus-visible:[&_span]:max-w-52 tw:hover:[transform:translate(12px,-50%)]",
  "tw:focus-visible:[transform:translate(12px,-50%)] tw:[&_i]:not-italic tw:[&_i]:pl-1.5 tw:[&_i]:pr-1",
  "tw:motion-reduce:[&_span]:[transition:none]",
].join(" ");
const OUTLINE = [
  "aa-ask-outline tw:fixed tw:z-20 tw:pointer-events-none tw:rounded-md tw:border-2 tw:border-ink",
  "tw:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)]",
].join(" ");
const OUTLINE_LABEL = [
  "tw:absolute tw:right-2 tw:top-1/2 tw:-translate-y-1/2 tw:py-1 tw:px-2.5 tw:rounded-md tw:bg-ink tw:text-surface",
  "tw:text-[.82rem] tw:font-medium tw:whitespace-nowrap",
].join(" ");

interface Pointed {
  row: Element;
  thing: Askable;
  box: DOMRect;
}

function pointedRow(target: EventTarget | null): Pointed | null {
  const row = target instanceof Element ? target.closest(ROW) : null;
  const thing = readAskable(row?.getAttribute("data-ask"));
  return row && thing ? { row, thing, box: row.getBoundingClientRect() } : null;
}

/** Follows the row the pointer or the keyboard is on; the button keeps its row while the pointer is on it. */
function usePointed(): [Pointed | null, () => void] {
  const [pointed, setPointed] = useState<Pointed | null>(null);
  useEffect(() => {
    const follow = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".aa-ask-point")) return;
      const next = pointedRow(target);
      setPointed((now) => (now?.row === next?.row && next ? now : next));
    };
    const leave = () => setPointed(null);
    document.addEventListener("pointerover", follow);
    document.addEventListener("focusin", follow);
    document.addEventListener("scroll", leave, true);
    window.addEventListener("hashchange", leave);
    return () => {
      document.removeEventListener("pointerover", follow);
      document.removeEventListener("focusin", follow);
      document.removeEventListener("scroll", leave, true);
      window.removeEventListener("hashchange", leave);
    };
  }, []);
  return [pointed, () => setPointed(null)];
}

/** While pointing, a click picks the row it's on instead of doing what the row does, and Escape stops. */
function usePicking(isOn: boolean) {
  useEffect(() => {
    if (!isOn) return;
    const pick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".aa-ask")) return;
      event.preventDefault();
      event.stopPropagation();
      const pointed = pointedRow(target);
      if (pointed) askAbout(pointed.thing);
      else isPointing.value = false;
    };
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape") isPointing.value = false;
    };
    document.documentElement.style.cursor = "crosshair";
    document.addEventListener("click", pick, true);
    document.addEventListener("keydown", stop);
    return () => {
      document.documentElement.style.cursor = "";
      document.removeEventListener("click", pick, true);
      document.removeEventListener("keydown", stop);
    };
  }, [isOn]);
}

/** Lights the rows a citation is about and brings the first into view; the light goes with the citation. */
function useLight(values: string[]) {
  useEffect(() => {
    if (!values.length) return;
    const wanted = new Set(values);
    const rows = [...document.querySelectorAll(ROW)].filter((row) =>
      wanted.has(readAskable(row.getAttribute("data-ask"))?.part.value ?? ""),
    );
    for (const row of rows) row.setAttribute(LIT, "");
    rows[0]?.scrollIntoView({ block: "center", behavior: "smooth" });
    return () => {
      for (const row of rows) row.removeAttribute(LIT);
    };
  }, [values]);
}

/** The values of everything on the page that can be pointed at. */
export function thingsOnPage(): string[] {
  return [...document.querySelectorAll(ROW)].flatMap(
    (row) => readAskable(row.getAttribute("data-ask"))?.part.value ?? [],
  );
}

export function AskPointer() {
  const [pointed, forget] = usePointed();
  usePicking(isPointing.value);
  useLight(litThings.value);
  useEffect(
    () => () => {
      isPointing.value = false;
      litThings.value = [];
    },
    [],
  );
  if (!pointed) return null;
  const { box, thing } = pointed;
  const label = `Ask about this ${thing.what}`;
  if (isPointing.value) {
    const place = { left: box.left, top: box.top, width: box.width, height: box.height };
    return (
      <div class={OUTLINE} style={place}>
        <span class={OUTLINE_LABEL}>{label}</span>
      </div>
    );
  }
  const place = { right: window.innerWidth - box.right, top: box.top + box.height / 2 };
  const ask = () => {
    askAbout(thing);
    forget();
  };
  return (
    <button type="button" class={BUTTON} style={place} aria-label={label} onClick={ask}>
      <Icon of={MessageCirclePlus} size={16} />
      <span aria-hidden="true">
        <i>{label}</i>
      </span>
    </button>
  );
}

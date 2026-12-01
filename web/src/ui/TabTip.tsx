/**
 * A tab's hover card: pointed at for a moment (or reached with the keyboard), a tab says what it is about, what's on
 * it and where it reads from, in a small card under it with an arrow pointing at the tab. The card is a manual popover,
 * so it sits in the browser's top layer, over the sticky bars and outside the tab strip's scrolling box; a browser
 * without popovers gets the same card as a fixed box. Escape, a click, a scroll or the pointer leaving closes it.
 */

import type { LucideIcon } from "lucide-preact";
import { Database, MousePointerClick } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { TipFact } from "../lib/tabTips";
import { Icon } from "./Icon";

const SHOW_AFTER_MS = 350;
const GAP_PX = 9;
const EDGE_PX = 12;
const ON_CLASS = "aa-tip-on";

export interface TipCard {
  title: string;
  /** A line drawing, or a picture (a service's icon), before the title. */
  icon?: LucideIcon | undefined;
  picture?: string | undefined;
  /** A word beside the title: 'Open now', 'Showing'. */
  badge?: string | undefined;
  /** What kind of place it is, above the rest. */
  kind?: string | undefined;
  about?: string | undefined;
  shows?: string[] | undefined;
  facts?: TipFact[] | undefined;
  reads?: string | undefined;
  /** What a click or a key does, at the foot. */
  hint?: string | undefined;
}

/** What the element the card is about takes: its pointer and focus handlers, and the card's ID to be described by. */
export interface TipTarget {
  onPointerEnter: (event: PointerEvent) => void;
  onPointerLeave: () => void;
  onPointerDown: () => void;
  onFocusIn: (event: FocusEvent) => void;
  onFocusOut: () => void;
  describedBy: string;
}

function canPop(element: HTMLElement): boolean {
  return typeof element.showPopover === "function";
}

/** The card under its tab, kept on screen, or above it when there's no room below; the arrow follows the tab. */
function place(card: HTMLElement, anchor: HTMLElement) {
  const tab = anchor.getBoundingClientRect();
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const middle = tab.left + tab.width / 2;
  const left = Math.min(Math.max(middle - width / 2, EDGE_PX), window.innerWidth - width - EDGE_PX);
  const fitsBelow = tab.bottom + GAP_PX + height <= window.innerHeight - EDGE_PX;
  const top = fitsBelow ? tab.bottom + GAP_PX : Math.max(tab.top - GAP_PX - height, EDGE_PX);
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
  card.style.setProperty("--aa-tip-arrow", `${Math.round(middle - left)}px`);
  card.classList.toggle("aa-tip-above", !fitsBelow);
}

function show(card: HTMLElement, anchor: HTMLElement) {
  card.classList.add(ON_CLASS);
  if (canPop(card) && !card.matches(":popover-open")) card.showPopover();
  place(card, anchor);
}

function hide(card: HTMLElement) {
  card.classList.remove(ON_CLASS);
  if (canPop(card) && card.matches(":popover-open")) card.hidePopover();
}

function CardBody({ card }: { card: TipCard }) {
  return (
    <>
      <div class="aa-tip-head">
        {card.picture ? <img src={card.picture} alt="" width={18} height={18} /> : null}
        {card.icon ? <Icon of={card.icon} size={16} /> : null}
        <strong>{card.title}</strong>
        {card.badge ? <span class="aa-tip-badge">{card.badge}</span> : null}
      </div>
      {card.kind ? <p class="aa-tip-kind">{card.kind}</p> : null}
      {card.about ? <p class="aa-tip-about">{card.about}</p> : null}
      {card.shows?.length ? (
        <ul class="aa-tip-shows">
          {card.shows.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
      ) : null}
      {card.facts?.length ? (
        <dl class="aa-tip-facts">
          {card.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {card.reads ? (
        <p class="aa-tip-reads">
          <Icon of={Database} size={13} />
          <span>Reads {card.reads}</span>
        </p>
      ) : null}
      {card.hint ? (
        <p class="aa-tip-hint">
          <Icon of={MousePointerClick} size={13} />
          <span>{card.hint}</span>
        </p>
      ) : null}
    </>
  );
}

/**
 * A tab with its hover card: `children` draws the tab from the handlers it's given (spread on the element the
 * pointer is over, `describedBy` on the link or button itself), and the card follows it.
 */
export function WithTip({ card, children }: { card: TipCard; children: (target: TipTarget) => ComponentChildren }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);

  const close = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  const openSoon = (element: EventTarget | null, delay: number) => {
    if (!(element instanceof HTMLElement)) return;
    anchor.current = element;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (open && anchor.current) show(element, anchor.current);
    else hide(element);
  }, [open, card]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const target: TipTarget = {
    onPointerEnter: (event) => {
      if (event.pointerType !== "touch") openSoon(event.currentTarget, SHOW_AFTER_MS);
    },
    onPointerLeave: close,
    onPointerDown: close,
    onFocusIn: (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(":focus-visible"))
        openSoon(event.currentTarget, 0);
    },
    onFocusOut: close,
    describedBy: id,
  };

  return (
    <>
      {children(target)}
      <div ref={box} id={id} class="aa-tip" role="tooltip" popover="manual">
        <CardBody card={card} />
      </div>
    </>
  );
}

/** The handlers alone, for an element that isn't the one described (the strip's tab box around its link). */
export function pointerHandlers(target: TipTarget): Omit<TipTarget, "describedBy"> {
  const { describedBy: _unused, ...handlers } = target;
  return handlers;
}

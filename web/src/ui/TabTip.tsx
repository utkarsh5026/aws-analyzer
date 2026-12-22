/**
 * A tab's hover card: pointed at for a moment (or reached with the keyboard), a tab says what it is about, what's on
 * it and where it reads from, in a small card under it with an arrow pointing at the tab. The card is a manual popover,
 * so it sits in the browser's top layer, over the sticky bars and outside the tab strip's scrolling box; a browser
 * without popovers gets the same card as a fixed box. Escape, a click, a scroll or the pointer leaving closes it: the
 * keys are listened for from the moment the card shows, so an Escape pressed at once isn't lost.
 */

import type { LucideIcon } from "lucide-preact";
import { Database, MousePointerClick } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { TipFact } from "../lib/tabTips";
import { AgentMark } from "./agent/parts";
import { Icon } from "./Icon";

const TIP_HEAD = [
  "aa-tip-head tw:flex tw:items-center tw:gap-2 tw:[&:is(html_*)_img]:rounded-sm tw:[&_img]:flex-none",
  "tw:[&_strong]:text-[.95rem] tw:[&_strong]:font-semibold",
].join(" ");
const TIP_BADGE = [
  "aa-tip-badge tw:ml-auto tw:py-[1px] tw:px-2 tw:rounded-full tw:bg-accent-soft tw:text-accent-deep",
  "tw:text-[.7rem] tw:font-semibold tw:[letter-spacing:.03em] tw:uppercase tw:whitespace-nowrap",
].join(" ");
const TIP_SHOWS = [
  "aa-tip-shows tw:mt-[7px] tw:mx-0 tw:mb-0 tw:p-0 tw:list-none tw:[&_li]:relative tw:[&_li]:pl-3.5",
  "tw:[&_li]:text-ink tw:[&_li::before]:[content:''] tw:[&_li::before]:absolute",
  "tw:[&_li::before]:left-0.5 tw:[&_li::before]:top-[.62em] tw:[&_li::before]:w-[5px]",
  "tw:[&_li::before]:h-[5px] tw:[&_li::before]:rounded-[50%] tw:[&_li::before]:bg-accent",
].join(" ");
const TIP_FACTS = [
  "aa-tip-facts tw:grid tw:grid-cols-[auto_1fr] tw:gap-[2px_10px] tw:mt-2 tw:mx-0 tw:mb-0",
  "tw:[&_div]:contents tw:[&_dt]:text-muted tw:[&_dt]:[font:.76rem_var(--mono)] tw:[&_dd]:m-0",
  "tw:[&_dd]:[font:.78rem_var(--mono)] tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const TIP_READS = [
  "aa-tip-reads tw:[.aa-tip_&]:flex tw:[.aa-tip_&]:items-start tw:[.aa-tip_&]:gap-1.5",
  "tw:[.aa-tip_&]:mt-[9px] tw:[.aa-tip_&]:pt-2 tw:[.aa-tip_&]:border-t tw:[.aa-tip_&]:border-t-line",
  "tw:[.aa-tip_&]:text-muted tw:[.aa-tip_&]:text-[.77rem]",
].join(" ");
const TIP_HINT = [
  "aa-tip-hint tw:[.aa-tip_&]:flex tw:[.aa-tip_&]:items-start tw:[.aa-tip_&]:gap-1.5",
  "tw:[.aa-tip_&]:mt-[9px] tw:[.aa-tip_&]:pt-2 tw:[.aa-tip_&]:border-t tw:[.aa-tip_&]:border-t-line",
  "tw:[.aa-tip_&]:text-muted tw:[.aa-tip_&]:text-[.77rem] tw:[.aa-tip_.aa-tip-reads_+_&]:mt-1",
  "tw:[.aa-tip_.aa-tip-reads_+_&]:pt-0 tw:[.aa-tip_.aa-tip-reads_+_&]:border-t-0",
].join(" ");
const TIP = [
  "aa-tip tw:[--aa-tip-arrow:50%] tw:fixed tw:inset-auto tw:m-0 tw:z-50 tw:w-max",
  "tw:max-w-[min(320px,calc(100vw_-_24px))] tw:pt-3 tw:px-3.5 tw:pb-[11px] tw:border tw:border-line-2",
  "tw:rounded-xl tw:bg-surface tw:text-ink",
  "tw:[box-shadow:0_10px_28px_rgba(43,38,34,.14),0_2px_6px_rgba(43,38,34,.06)]",
  "tw:[font:400_.84rem/1.5_var(--sans)] tw:text-left tw:pointer-events-none tw:overflow-visible",
  "tw:[&:not(.aa-tip-on)]:hidden tw:[&.aa-tip-on]:[animation:aa-tip-in_.14s_ease-out]",
  "tw:[&::before]:[content:''] tw:[&::before]:absolute tw:[&::before]:-top-1.5",
  "tw:[&::before]:left-[var(--aa-tip-arrow)] tw:[&::before]:w-2.5 tw:[&::before]:h-2.5",
  "tw:[&::before]:bg-surface tw:[&::before]:border tw:[&::before]:border-line-2",
  "tw:[&::before]:border-r-0 tw:[&::before]:border-b-0",
  "tw:[&::before]:[transform:translateX(-50%)_rotate(45deg)] tw:[&.aa-tip-above::before]:top-auto",
  "tw:[&.aa-tip-above::before]:-bottom-1.5",
  "tw:[&.aa-tip-above::before]:[transform:translateX(-50%)_rotate(225deg)] tw:[&_p]:m-0",
  "tw:[:root[data-theme='dark']_&]:[box-shadow:0_10px_28px_rgba(0,0,0,.45)]",
  "tw:motion-reduce:[&:is(html_*).aa-tip-on]:[animation:none]",
].join(" ");

const SHOW_AFTER_MS = 350;
const GAP_PX = 9;
const EDGE_PX = 12;
const ON_CLASS = "aa-tip-on";

export interface TipCard {
  title: string;
  /** A line drawing, or a picture (a service's icon), before the title. */
  icon?: LucideIcon | undefined;
  picture?: string | undefined;
  /** The agent's own mark (Nim) in place of either. */
  isAgent?: boolean | undefined;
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
      <div class={TIP_HEAD}>
        {card.picture ? <img src={card.picture} alt="" width={18} height={18} /> : null}
        {card.isAgent ? <AgentMark size={24} /> : null}
        {card.icon ? <Icon of={card.icon} size={16} /> : null}
        <strong>{card.title}</strong>
        {card.badge ? <span class={TIP_BADGE}>{card.badge}</span> : null}
      </div>
      {card.kind ? (
        <p class="aa-tip-kind tw:[.aa-tip_&]:mt-[3px] tw:[.aa-tip_&]:text-muted tw:[.aa-tip_&]:text-[.78rem]">
          {card.kind}
        </p>
      ) : null}
      {card.about ? <p class="aa-tip-about tw:[.aa-tip_&]:mt-[7px]">{card.about}</p> : null}
      {card.shows?.length ? (
        <ul class={TIP_SHOWS}>
          {card.shows.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
      ) : null}
      {card.facts?.length ? (
        <dl class={TIP_FACTS}>
          {card.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {card.reads ? (
        <p class={TIP_READS}>
          <Icon of={Database} size={13} />
          <span>Reads {card.reads}</span>
        </p>
      ) : null}
      {card.hint ? (
        <p class={TIP_HINT}>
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

  useLayoutEffect(() => {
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
      <div ref={box} id={id} class={TIP} role="tooltip" popover="manual">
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

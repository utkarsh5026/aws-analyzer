/**
 * How things move from one place to another: a tab bar's marker, a strip's tabs, a table's rows. Each reads where
 * things are at most once per change, then hands the browser an animation of `translate`, `scale` or `opacity` only,
 * which its compositor plays without laying the page out again, so nothing here costs a frame while the page works.
 * Nothing moves when the system asks for less motion.
 */

import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { prefersStillness } from "./stillness";

const GLIDE_MS = 260;
const ENTER_MS = 240;
const SPRING = "cubic-bezier(.2,.9,.25,1)";
const PAGE_RISE = 10;
const TAB_SLIDE = 22;
const MOST_MOVED = 60;
const FARTHEST = 140;

interface Spot {
  left: number;
  top: number;
  width: number;
  height: number;
}

function spotOf(element: HTMLElement): Spot {
  return {
    left: element.offsetLeft,
    top: element.offsetTop,
    width: element.offsetWidth,
    height: element.offsetHeight,
  };
}

function near(distance: number): number {
  return Math.max(-FARTHEST, Math.min(FARTHEST, distance));
}

/** Slides the marker the picked item draws in its ::after from where the last picked item was. */
function glideMarker(picked: HTMLElement, from: Spot, to: Spot) {
  picked.animate(
    [
      {
        translate: `${from.left - to.left}px ${from.top - to.top}px`,
        scale: `${from.width / to.width} ${from.height / to.height}`,
      },
      { translate: "0 0", scale: "1 1" },
    ],
    { duration: GLIDE_MS, easing: SPRING, pseudoElement: "::after" },
  );
}

/** What's under a tab bar comes in from the side of the tab that was picked. */
function enterBeside(bar: HTMLElement, direction: number) {
  for (let next = bar.nextElementSibling; next; next = next.nextElementSibling) {
    next.animate(
      [
        { opacity: 0, translate: `${direction * TAB_SLIDE}px 0` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: ENTER_MS, easing: SPRING },
    );
  }
}

/**
 * For a bar whose picked item (.aa-on) draws its marker in ::after: the marker glides to the item picked next. With
 * `entersBelow`, what's under the bar comes in from that side too.
 */
export function useGlide<Box extends HTMLElement>({ entersBelow = false } = {}): RefObject<Box | null> {
  const bar = useRef<Box>(null);
  const last = useRef<{ item: HTMLElement; spot: Spot } | null>(null);
  useLayoutEffect(() => {
    const picked = bar.current?.querySelector<HTMLElement>(".aa-on") ?? null;
    if (picked === last.current?.item) return;
    const before = last.current?.spot;
    last.current = picked ? { item: picked, spot: spotOf(picked) } : null;
    if (!before || !last.current || !bar.current || prefersStillness()) return;
    const now = last.current.spot;
    glideMarker(last.current.item, before, now);
    if (entersBelow) enterBeside(bar.current, Math.sign(now.left - before.left));
  });
  return bar;
}

/** Whether an item is in sight inside its scrolling box: one that isn't has nothing to show for moving. */
function isInSight(spot: Spot, box: HTMLElement): boolean {
  const isAcross = spot.left + spot.width > box.scrollLeft && spot.left < box.scrollLeft + box.clientWidth;
  return isAcross && spot.top + spot.height > box.scrollTop && spot.top < box.scrollTop + box.clientHeight;
}

/**
 * For a scrolling box of keyed items: when `order` changes, each item in sight slides from its old place to its new
 * one, and, with `popsNew`, one that wasn't there pops in. The box must be the items' offset parent.
 */
export function useFlip<Box extends HTMLElement>(
  order: string,
  selector: string,
  popsNew = false,
): RefObject<Box | null> {
  const box = useRef<Box>(null);
  const lastOrder = useRef(order);
  const before = useRef<Map<HTMLElement, Spot> | null>(null);
  const items = () => [...(box.current?.querySelectorAll<HTMLElement>(selector) ?? [])];
  if (order !== lastOrder.current && box.current && !prefersStillness()) {
    before.current = new Map(items().map((item) => [item, spotOf(item)]));
  }
  lastOrder.current = order;

  useLayoutEffect(() => {
    const spots = before.current;
    before.current = null;
    const scroller = box.current;
    if (!spots || !scroller) return;
    const inSight = items()
      .map((item) => ({ item, spot: spotOf(item), from: spots.get(item) }))
      .filter(({ spot }) => isInSight(spot, scroller))
      .slice(0, MOST_MOVED);
    for (const { item, spot, from } of inSight) {
      if (from) slide(item, near(from.left - spot.left), near(from.top - spot.top));
      else if (popsNew) pop(item);
    }
  }, [order]);
  return box;
}

const LEAVE_MS = 180;

/** Fades out something already taken off the page, from where it was. */
function fadeAway(item: HTMLElement, { left, top, width }: DOMRect) {
  item.classList.add("aa-leaving");
  item.inert = true;
  Object.assign(item.style, {
    position: "fixed",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    margin: "0",
  });
  document.body.append(item);
  for (const again of item.getAnimations({ subtree: true })) again.cancel();
  const fade = item.animate([{ opacity: 1 }, { opacity: 0, translate: "0 4px" }], LEAVE_MS);
  fade.finished.finally(() => item.remove()).catch(() => undefined);
}

/**
 * For the corner's notices, which stand on its foot: when `order` changes, one that's gone fades out from where it was,
 * and the others slide to their new places. Their box may come and go with them.
 */
export function useNotices(order: string, selector: string): RefObject<HTMLDivElement | null> {
  const box = useRef<HTMLDivElement>(null);
  const lastOrder = useRef(order);
  const before = useRef<Map<HTMLElement, DOMRect> | null>(null);
  if (order !== lastOrder.current && box.current && !prefersStillness()) {
    const items = [...box.current.querySelectorAll<HTMLElement>(selector)];
    before.current = new Map(items.map((item) => [item, item.getBoundingClientRect()]));
  }
  lastOrder.current = order;

  useLayoutEffect(() => {
    const spots = before.current;
    before.current = null;
    for (const [item, from] of spots ?? []) {
      if (!item.isConnected) fadeAway(item, from);
      else slide(item, 0, from.top - item.getBoundingClientRect().top);
    }
  }, [order]);
  return box;
}

function slide(item: HTMLElement, left: number, top: number) {
  if (!left && !top) return;
  item.animate([{ translate: `${left}px ${top}px` }, { translate: "0 0" }], { duration: GLIDE_MS, easing: SPRING });
}

function pop(item: HTMLElement) {
  item.animate(
    [
      { opacity: 0, scale: 0.8, translate: "0 10px" },
      { opacity: 1, scale: 1, translate: "0 0" },
    ],
    { duration: GLIDE_MS, easing: SPRING },
  );
}

/** The page rises a little into place whenever `page` changes: another page, not another tab or option of it. */
export function usePageEntrance(page: string): RefObject<HTMLElement | null> {
  const main = useRef<HTMLElement>(null);
  const last = useRef(page);
  useLayoutEffect(() => {
    if (page === last.current) return;
    last.current = page;
    if (prefersStillness()) return;
    main.current?.animate(
      [
        { opacity: 0, translate: `0 ${PAGE_RISE}px` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: ENTER_MS, easing: SPRING },
    );
  }, [page]);
  return main;
}

const REVEAL_MS = 480;

/**
 * Makes a change to the whole page's colours spread out from the click as a circle. Where the browser can't, or
 * under reduced motion, the change is made at once.
 */
export function revealFrom(event: MouseEvent, change: () => void) {
  if (typeof document.startViewTransition !== "function" || prefersStillness()) {
    change();
    return;
  }
  const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const x = event.clientX || button.left + button.width / 2;
  const y = event.clientY || button.top + button.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const transition = document.startViewTransition(change);
  transition.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        { duration: REVEAL_MS, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => undefined);
}

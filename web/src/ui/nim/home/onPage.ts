/**
 * The Nims and icons already on the page, which Nim's way home begins among and its way back ends among: which one it
 * sets off from or lands on, and the others popping in.
 */

import { moodOfClasses, type Point, standingAt } from "../../../lib/homeShow";
import type { Mood } from "../../../lib/nim";
import { SPRING, squashed } from "./stage";

const NIMS = ".aa-nim";
const ICONS = ".aa-mood-icon";
const PANEL = ".aa-appearance-panel";
/** Where Nim stands best, first: beside the words it belongs to, in its scene, then anywhere. */
const BEST_PLACES = [".aa-live-nim .aa-nim", ".aa-scene .aa-nim", NIMS];
const POP_MS = 420;
const POPPED = [
  { scale: 0, opacity: 0 },
  { scale: 1, opacity: 1 },
];

export interface FoundNim {
  element: HTMLElement;
  stands: Point & { scale: number };
  mood: Mood;
}

/** An open Appearance menu's left edge, or the screen's right one. */
export function roomLeftOfPanel(): number {
  return document.querySelector(PANEL)?.getBoundingClientRect().left ?? window.innerWidth;
}

function isInSight(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (!box.width || box.top < 0 || box.bottom > window.innerHeight) return false;
  const front = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(front) && !front?.closest(PANEL);
}

function outsideTheShow(selector: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].filter((each) => !each.closest(".aa-home-show"));
}

/** The Nim the reader would say is Nim: the first in sight, in its best place. */
export function leadNim(): FoundNim | null {
  for (const place of BEST_PLACES) {
    const element = outsideTheShow(place).find(isInSight);
    if (!element) continue;
    const wrapper = element.closest(".aa-live-nim");
    for (const landing of wrapper?.getAnimations() ?? []) landing.finish();
    const { left, bottom, width } = element.getBoundingClientRect();
    return { element, stands: standingAt({ left, bottom, width }), mood: moodOfClasses(element.className) };
  }
  return null;
}

/** Runs `act` once the page has drawn what a signal just changed, before the browser paints it. */
export function onceDrawn(act: () => void) {
  void Promise.resolve().then(act);
}

/** The icons that took the Nims' places pop in; the one where Nim stood (`lead`) once it has left. */
export function popIcons(lead: DOMRect | null, leadDelay: number) {
  for (const icon of outsideTheShow(ICONS).filter(isInSight)) {
    const box = icon.getBoundingClientRect();
    const isLeads = lead !== null && box.left < lead.right && box.right > lead.left && box.top < lead.bottom;
    const delay = isLeads && box.bottom > lead.top ? leadDelay : 0;
    icon.animate(POPPED, { duration: POP_MS, delay, easing: SPRING, fill: "backwards" });
  }
}

/** The Nims that took the icons' places pop in, but for the one Nim is about to land on. */
export function popNims(lead: FoundNim | null) {
  for (const nim of outsideTheShow(NIMS)) {
    if (nim !== lead?.element) nim.animate(POPPED, { duration: POP_MS, easing: SPRING, fill: "backwards" });
  }
}

/** Keeps a Nim out of sight for the hop that ends on it, then squashes it as if it had landed. */
export function landOn(nim: HTMLElement, after: number) {
  nim.animate([{ opacity: 0 }, { opacity: 0 }], after);
  const origin = { transformOrigin: "50% 100%" };
  const frames = squashed().map((frame) => ({ ...frame, ...origin }));
  nim.animate(frames, { duration: POP_MS, delay: after, easing: "ease-out" });
}

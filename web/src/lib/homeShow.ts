/**
 * Where things are and where they fly when Nim goes home or comes back (ui/nim/home/): the house's place on the
 * screen, where a Nim stands, the arc of a hop and the confetti's flights. Pure, so it's tested here.
 */

import { MOODS, type Mood } from "./nim";

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  bottom: number;
  width: number;
}

export interface HousePlace {
  left: number;
  top: number;
  /** Where Nim's feet are at the door, and on the cloud in front of the house. */
  door: Point;
  yard: Point;
}

/** The house's drawing, cloud and all, in pixels; the last of the cloud is under the screen's edge. */
export const HOUSE = { width: 560, height: 410 };
const HOUSE_SHOWN = 392;
const DOOR: Point = { x: 130, y: 310 };
const YARD: Point = { x: 395, y: 330 };

/** The actor's drawing is made at this size, and scaled to the Nim it stands in for. */
export const ACTOR_SIZE = 120;

const ARC_STEPS = 14;

/** Puts the house at the bottom of the screen, in the middle of what's left of `roomTo` (an open panel's left edge). */
export function placeHouse(roomTo: number, screenHeight: number): HousePlace {
  const left = Math.max(0, Math.round((roomTo - HOUSE.width) / 2));
  const top = Math.max(0, screenHeight - HOUSE_SHOWN);
  return {
    left,
    top,
    door: { x: left + DOOR.x, y: top + DOOR.y },
    yard: { x: left + YARD.x, y: top + YARD.y },
  };
}

/** Where a Nim's feet are, and how big it is beside the actor. */
export function standingAt(box: Box): Point & { scale: number } {
  return { x: box.left + box.width / 2, y: box.bottom, scale: box.width / ACTOR_SIZE };
}

/** The places a hop goes through, `height` pixels above the straight line at its middle. */
export function arcBetween(from: Point, to: Point, height: number): Point[] {
  return Array.from({ length: ARC_STEPS + 1 }, (_, step) => {
    const along = step / ARC_STEPS;
    const lift = height * 4 * along * (1 - along);
    return { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along - lift };
  });
}

/** Where each piece of confetti is thrown, from a burst's middle: a fan over it, near and far by turns. */
export function confettiFlights(count: number): Point[] {
  const flattest = 0.08;
  return Array.from({ length: count }, (_, piece) => {
    const share = count > 1 ? piece / (count - 1) : 0.5;
    const angle = -Math.PI * (flattest + (1 - 2 * flattest) * share);
    const reach = 150 + ((piece * 67) % 130);
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
  });
}

/** The mood a drawn Nim is in, from the class that says it (aa-is-flopped). */
export function moodOfClasses(classes: string): Mood {
  const name = /(?:^|\s)aa-is-(\w+)/.exec(classes)?.[1] ?? "";
  return MOODS.find((mood) => mood === name) ?? "";
}

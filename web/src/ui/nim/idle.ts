/**
 * What Nim does now and then once its mood has played out: one gesture with its whole body (a wave, a stretch, a few
 * dance steps), then stillness again. A timer picks it, rather than a CSS loop, so nothing runs between gestures, a
 * page in the background gets none, and two never come at an even beat. The Web Animations API plays it over the layer's own CSS and leaves nothing behind.
 */

import { useEffect } from "preact/hooks";
import { firstWait, type Gesture, idleWait, type Mood, pickGesture } from "../../lib/nim";
import { WATERING } from "../../lib/nimLimbs";
import { prefersStillness } from "../stillness";

/** What one layer does in a gesture. A frame says only what's on the way: it sets off from rest and comes back to it. */
interface Part {
  /** The layer that moves, by its class in Nim.tsx or Limbs.tsx. */
  layer: string;
  frames: Keyframe[];
}

interface Move {
  ms: number;
  parts: Part[];
}

const FREE_ARM = "arm:not(.aa-right)";
const FREE_FOREARM = "forearm:not(.aa-right)";
const LENS_ARM = "arm.aa-right";
const LENS_FOREARM = "forearm.aa-right";
const LEFT_LEG = "leg:not(.aa-right)";
const LEFT_SHIN = "shin:not(.aa-right)";
const RIGHT_LEG = "leg.aa-right";
const RIGHT_SHIN = "shin.aa-right";

/** A joint at `degrees` from hanging straight, positive away from the body. */
const at = (degrees: number, offset: number): Keyframe => ({
  rotate: `calc(var(--aa-side) * ${degrees}deg)`,
  offset,
});

/** A joint `degrees` further out than where its mood rests it. */
const by = (degrees: number, offset: number): Keyframe => ({
  rotate: `calc(var(--aa-side) * (var(--aa-at) + ${degrees}deg))`,
  offset,
});

/** A knee lifted at each of `beats`, and down between them. */
function steps(leg: string, shin: string, beats: number[]): Part[] {
  const lifted = (degrees: number) =>
    beats.flatMap((beat) => [by(0, beat - 0.1), by(degrees, beat), by(0, beat + 0.1)]);
  return [
    { layer: leg, frames: lifted(42) },
    { layer: shin, frames: lifted(-66) },
  ];
}

/** Water falling from the can to the plant, one splash after another. */
const POURING: Keyframe[] = [0.38, 0.46, 0.54].flatMap((offset) => [
  { opacity: 0, translate: "0 -3%", offset },
  { opacity: 1, translate: "0 0", offset: offset + 0.03 },
  { opacity: 0, translate: "0 15%", offset: offset + 0.075 },
]);

const MOVES: Record<Gesture, Move> = {
  blink: {
    ms: 420,
    parts: [
      {
        layer: "eyes",
        frames: [
          { scale: "1 .1", offset: 0.25 },
          { scale: "1 1", offset: 0.5 },
          { scale: "1 .1", offset: 0.75 },
        ],
      },
    ],
  },
  glance: {
    ms: 1900,
    parts: [
      {
        layer: "eyes",
        frames: [
          { translate: "-3% 0", offset: 0.15 },
          { translate: "-3% 0", offset: 0.42 },
          { translate: "3% 0", offset: 0.58 },
          { translate: "3% 0", offset: 0.85 },
        ],
      },
      {
        layer: "head",
        frames: [
          { rotate: "-5deg", offset: 0.15 },
          { rotate: "-5deg", offset: 0.42 },
          { rotate: "5deg", offset: 0.58 },
          { rotate: "5deg", offset: 0.85 },
        ],
      },
    ],
  },
  peer: {
    ms: 2200,
    parts: [
      {
        layer: "torso",
        frames: [
          { rotate: "7deg", offset: 0.3 },
          { rotate: "7deg", offset: 0.7 },
        ],
      },
      { layer: LENS_ARM, frames: [by(34, 0.3), by(28, 0.5), by(34, 0.7)] },
      { layer: LENS_FOREARM, frames: [by(-30, 0.3), by(-22, 0.5), by(-30, 0.7)] },
      { layer: LEFT_LEG, frames: [by(16, 0.3), by(16, 0.7)] },
    ],
  },
  hop: {
    ms: 720,
    parts: [
      {
        layer: "self",
        frames: [
          { scale: "1.06 .92", translate: "0 0", offset: 0.2 },
          { scale: ".96 1.05", translate: "0 -12%", offset: 0.5 },
          { scale: "1.05 .94", translate: "0 0", offset: 0.8 },
        ],
      },
      ...[LEFT_LEG, RIGHT_LEG].map((layer) => ({ layer, frames: [by(0, 0.2), by(26, 0.5), by(0, 0.8)] })),
      { layer: FREE_ARM, frames: [by(36, 0.5)] },
    ],
  },
  tilt: {
    ms: 1500,
    parts: [
      {
        layer: "torso",
        frames: [
          { rotate: "-6deg", offset: 0.3 },
          { rotate: "5deg", offset: 0.7 },
        ],
      },
    ],
  },
  sigh: {
    ms: 2200,
    parts: [
      {
        layer: "torso",
        frames: [
          { scale: "1.03 1.05", offset: 0.4 },
          { scale: "1.02 .95", offset: 0.75 },
        ],
      },
      { layer: FREE_ARM, frames: [by(12, 0.4), by(-6, 0.75)] },
    ],
  },
  wave: {
    ms: 2300,
    parts: [
      { layer: FREE_ARM, frames: [at(112, 0.18), at(112, 0.82)] },
      { layer: FREE_FOREARM, frames: [at(80, 0.18), at(20, 0.34), at(80, 0.5), at(20, 0.66), at(80, 0.82)] },
      {
        layer: "torso",
        frames: [
          { rotate: "4deg", offset: 0.18 },
          { rotate: "4deg", offset: 0.82 },
        ],
      },
    ],
  },
  stretch: {
    ms: 2600,
    parts: [
      { layer: FREE_ARM, frames: [at(150, 0.35), at(156, 0.65)] },
      { layer: FREE_FOREARM, frames: [at(12, 0.35), at(0, 0.65)] },
      { layer: LENS_ARM, frames: [at(132, 0.35), at(140, 0.65)] },
      { layer: LENS_FOREARM, frames: [at(16, 0.35), at(4, 0.65)] },
      {
        layer: "torso",
        frames: [
          { scale: ".98 1.05", offset: 0.35 },
          { scale: ".97 1.07", offset: 0.65 },
        ],
      },
    ],
  },
  dance: {
    ms: 2600,
    parts: [
      ...steps(LEFT_LEG, LEFT_SHIN, [0.2, 0.6]),
      ...steps(RIGHT_LEG, RIGHT_SHIN, [0.4, 0.8]),
      {
        layer: "torso",
        frames: [0.2, 0.4, 0.6, 0.8].map((offset, beat) => ({
          rotate: beat % 2 ? "-8deg" : "8deg",
          translate: "0 -3%",
          offset,
        })),
      },
      { layer: FREE_ARM, frames: [at(105, 0.2), at(50, 0.4), at(105, 0.6), at(50, 0.8)] },
      { layer: FREE_FOREARM, frames: [at(60, 0.2), at(-60, 0.4), at(60, 0.6), at(-60, 0.8)] },
      { layer: LENS_ARM, frames: [by(10, 0.2), by(40, 0.4), by(10, 0.6), by(40, 0.8)] },
    ],
  },
  kick: {
    ms: 1300,
    parts: [
      { layer: RIGHT_LEG, frames: [by(-14, 0.3), by(40, 0.5), by(36, 0.65)] },
      { layer: RIGHT_SHIN, frames: [by(-20, 0.3), by(10, 0.5)] },
      {
        layer: "torso",
        frames: [
          { rotate: "4deg", offset: 0.3 },
          { rotate: "-7deg", offset: 0.5 },
        ],
      },
      { layer: FREE_ARM, frames: [by(-8, 0.3), by(26, 0.5)] },
    ],
  },
  shrug: {
    ms: 2000,
    parts: [
      { layer: FREE_ARM, frames: [at(48, 0.3), at(48, 0.7)] },
      { layer: FREE_FOREARM, frames: [at(62, 0.3), at(62, 0.7)] },
      { layer: LENS_ARM, frames: [at(48, 0.3), at(48, 0.7)] },
      { layer: LENS_FOREARM, frames: [at(62, 0.3), at(62, 0.7)] },
      {
        layer: "torso",
        frames: [
          { translate: "0 -2.5%", offset: 0.3 },
          { translate: "0 -2.5%", offset: 0.7 },
        ],
      },
      {
        layer: "head",
        frames: [
          { rotate: "-7deg", offset: 0.3 },
          { rotate: "-7deg", offset: 0.7 },
        ],
      },
    ],
  },
  water: {
    ms: 5600,
    parts: [
      {
        layer: "flower",
        frames: [
          { rotate: "-52deg", scale: ".86", offset: 0.12 },
          { rotate: "-56deg", scale: ".84", offset: 0.44 },
          { rotate: "8deg", scale: "1.12", offset: 0.66 },
          { rotate: "-6deg", scale: "1.2", offset: 0.76 },
          { rotate: "3deg", scale: "1.06", offset: 0.88 },
        ],
      },
      { layer: FREE_ARM, frames: [by(0, 0.16), at(WATERING.root, 0.28), at(WATERING.root, 0.7), by(0, 0.84)] },
      { layer: FREE_FOREARM, frames: [by(0, 0.16), at(WATERING.joint, 0.28), at(WATERING.joint, 0.7), by(0, 0.84)] },
      {
        layer: "can",
        frames: [
          { opacity: 0, offset: 0.26 },
          { opacity: 1, rotate: "0deg", offset: 0.29 },
          { opacity: 1, rotate: "0deg", offset: 0.32 },
          { opacity: 1, rotate: "-30deg", offset: 0.37 },
          { opacity: 1, rotate: "-26deg", offset: 0.5 },
          { opacity: 1, rotate: "-32deg", offset: 0.62 },
          { opacity: 1, rotate: "0deg", offset: 0.67 },
          { opacity: 0, offset: 0.7 },
        ],
      },
      { layer: "pour", frames: POURING },
      {
        layer: "torso",
        frames: [
          { rotate: "-6deg", offset: 0.3 },
          { rotate: "-7deg", offset: 0.65 },
          { rotate: "0deg", offset: 0.84 },
        ],
      },
      {
        layer: "eyes",
        frames: [
          { translate: "-4% 3%", offset: 0.1 },
          { translate: "-4% 3%", offset: 0.76 },
        ],
      },
    ],
  },
};

export const IDLE_ID = "aa-nim-idle";

/** Plays one gesture on the Nim in `box`, over whatever its mood has it doing. */
export function playGesture(box: HTMLElement, gesture: Gesture) {
  const { ms, parts } = MOVES[gesture];
  for (const { layer, frames } of parts) {
    const eased = frames.map((frame) => ({ easing: "ease-in-out", ...frame }));
    for (const element of box.querySelectorAll(`.aa-nim-${layer}`)) {
      element.animate(eased, { id: IDLE_ID, duration: ms });
    }
  }
}

/** Has the Nim in `box` make a small gesture now and then, for as long as it's on the page. */
export function useIdle(box: { current: HTMLElement | null }, mood: Mood) {
  useEffect(() => {
    if (prefersStillness()) return;
    let timer = 0;
    let isFirst = true;
    const gesture = () => {
      const picked = pickGesture(mood, isFirst ? 0 : Math.random());
      isFirst = false;
      if (picked && box.current && !document.hidden) playGesture(box.current, picked);
      timer = window.setTimeout(gesture, idleWait(Math.random()));
    };
    timer = window.setTimeout(gesture, firstWait(mood));
    return () => window.clearTimeout(timer);
  }, [box, mood]);
}

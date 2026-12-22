/**
 * What Nim does now and then once its mood has played out: one small gesture, then stillness again. A timer picks it,
 * rather than a CSS loop, so nothing runs between gestures, a page in the background gets none, and two never come at
 * an even beat. The Web Animations API plays it over the layer's own CSS and leaves nothing behind.
 */

import { useEffect } from "preact/hooks";
import { type Gesture, idleWait, type Mood, pickGesture } from "../../lib/nim";
import { prefersStillness } from "../stillness";

interface Move {
  /** The layer that moves, by its class in Nim.tsx. */
  layer: string;
  frames: Keyframe[];
  ms: number;
}

const REST: Keyframe = { translate: "0 0", rotate: "0deg", scale: "1 1" };

const MOVES: Record<Gesture, Move> = {
  blink: {
    layer: "eyes",
    ms: 420,
    frames: [
      REST,
      { scale: "1 .1", offset: 0.25 },
      { scale: "1 1", offset: 0.5 },
      { scale: "1 .1", offset: 0.75 },
      REST,
    ],
  },
  glance: {
    layer: "eyes",
    ms: 1900,
    frames: [
      REST,
      { translate: "-3% 0", offset: 0.15 },
      { translate: "-3% 0", offset: 0.42 },
      { translate: "3% 0", offset: 0.58 },
      { translate: "3% 0", offset: 0.85 },
      REST,
    ],
  },
  peer: {
    layer: "lens",
    ms: 1700,
    frames: [
      REST,
      { rotate: "-12deg", scale: "1.08", offset: 0.35 },
      { rotate: "-12deg", scale: "1.08", offset: 0.7 },
      REST,
    ],
  },
  hop: {
    layer: "self",
    ms: 720,
    frames: [
      REST,
      { scale: "1.06 .92", translate: "0 0", offset: 0.2 },
      { scale: ".96 1.05", translate: "0 -8%", offset: 0.5 },
      { scale: "1.05 .94", translate: "0 0", offset: 0.8 },
      REST,
    ],
  },
  tilt: {
    layer: "self",
    ms: 1500,
    frames: [REST, { rotate: "-5deg", offset: 0.3 }, { rotate: "4deg", offset: 0.7 }, REST],
  },
  sigh: {
    layer: "self",
    ms: 2200,
    frames: [REST, { scale: "1.03 1.05", offset: 0.4 }, { scale: "1.02 .95", offset: 0.75 }, REST],
  },
};

export const IDLE_ID = "aa-nim-idle";

/** Has the Nim in `box` make a small gesture now and then, for as long as it's on the page. */
export function useIdle(box: { current: HTMLElement | null }, mood: Mood) {
  useEffect(() => {
    if (prefersStillness()) return;
    let timer = 0;
    const gesture = () => {
      const picked = pickGesture(mood, Math.random());
      if (picked && !document.hidden) {
        const { layer, frames, ms } = MOVES[picked];
        box.current
          ?.querySelector(`.aa-nim-${layer}`)
          ?.animate(frames, { id: IDLE_ID, duration: ms, easing: "ease-in-out" });
      }
      timer = window.setTimeout(gesture, idleWait(Math.random()));
    };
    timer = window.setTimeout(gesture, idleWait(1));
    return () => window.clearTimeout(timer);
  }, [box, mood]);
}

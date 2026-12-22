/**
 * Where a replay is, as a signal: only what reads it is drawn again on each frame. It plays from where it stands (from
 * the start once it's over), stops at the end by itself, and a page in the background doesn't move it on.
 */

import { type Signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";

const LONGEST_FRAME_MS = 100;

export interface Playhead {
  /** Milliseconds into the replay. */
  at: Signal<number>;
  isPlaying: Signal<boolean>;
  /** Whether it was ever played or moved: until then the page shows how things ended. */
  hasBegun: Signal<boolean>;
  length: number;
  play: () => void;
  pause: () => void;
  replay: () => void;
  seek: (at: number) => void;
}

/** The playhead of a replay `length` milliseconds long. */
export function usePlayhead(length: number): Playhead {
  const at = useSignal(0);
  const isPlaying = useSignal(false);
  const hasBegun = useSignal(false);
  const frame = useRef(0);

  const pause = () => {
    cancelAnimationFrame(frame.current);
    isPlaying.value = false;
  };
  const playFrom = (start: number) => {
    cancelAnimationFrame(frame.current);
    at.value = start;
    hasBegun.value = true;
    isPlaying.value = true;
    let last = performance.now();
    const step = (now: number) => {
      const next = Math.min(length, at.peek() + Math.min(LONGEST_FRAME_MS, Math.max(0, now - last)));
      last = now;
      at.value = next;
      if (next >= length) isPlaying.value = false;
      else frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return {
    at,
    isPlaying,
    hasBegun,
    length,
    pause,
    play: () => playFrom(at.peek() >= length ? 0 : at.peek()),
    replay: () => playFrom(0),
    seek: (to) => {
      pause();
      hasBegun.value = true;
      at.value = Math.min(length, Math.max(0, to));
    },
  };
}

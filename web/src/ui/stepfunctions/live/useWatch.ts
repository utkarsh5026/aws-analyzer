/**
 * The clock of an execution being watched: `live` is how far it has got, by the server's clock, and `view` the moment
 * shown. Following keeps them together; pausing or going back leaves `live` running on, and playing from an earlier
 * moment catches up with it. Both are signals, so only what reads them is drawn again as they tick.
 */

import { type Signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { LiveRun } from "../../../lib/liveRun";

const TICK_MS = 90;
const LONGEST_TICK_SECONDS = 0.4;

export interface Watch {
  live: Signal<number>;
  view: Signal<number>;
  isFollowing: Signal<boolean>;
  isPlaying: Signal<boolean>;
  /** Whether lines drawn from here on are new, rather than the log drawn afresh at another moment. */
  isFresh: { current: boolean };
  /** Pauses what's moving, or plays on from here (from the start once it's at the end). */
  toggle: () => void;
  seek: (t: number) => void;
  goLive: () => void;
}

function reached(run: LiveRun, cameAt: number): number {
  if (run.end !== null) return run.end;
  const { execution, read_at } = run.sample;
  const atRead = (Date.parse(read_at) - Date.parse(execution.start ?? read_at)) / 1000;
  return Math.max(0, atRead + (performance.now() - cameAt) / 1000);
}

/** Watches `run`, whose sample came at `cameAt` (performance.now()). */
export function useWatch(run: LiveRun, cameAt: number): Watch {
  const live = useSignal(reached(run, cameAt));
  const view = useSignal(live.peek());
  const isFollowing = useSignal(true);
  const isPlaying = useSignal(false);
  const isFresh = useRef(false);
  const now = useRef({ run, cameAt });
  now.current = { run, cameAt };

  useEffect(() => {
    let last = performance.now();
    const tick = () => {
      const moment = performance.now();
      const by = Math.min(LONGEST_TICK_SECONDS, (moment - last) / 1000);
      last = moment;
      live.value = reached(now.current.run, now.current.cameAt);
      if (isFollowing.peek()) view.value = live.peek();
      else if (isPlaying.peek()) {
        view.value = Math.min(live.peek(), view.peek() + by);
        if (view.peek() >= live.peek()) {
          isPlaying.value = false;
          isFollowing.value = true;
        }
      }
    };
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const showAt = (t: number) => {
    isFresh.current = false;
    view.value = Math.min(live.peek(), Math.max(0, t));
  };
  return {
    live,
    view,
    isFollowing,
    isPlaying,
    isFresh,
    seek: (t) => {
      isFollowing.value = false;
      isPlaying.value = false;
      showAt(t);
    },
    goLive: () => {
      isPlaying.value = false;
      isFollowing.value = true;
      showAt(live.peek());
    },
    toggle: () => {
      const isOver = now.current.run.end !== null && view.peek() >= live.peek();
      if (isOver) {
        isFollowing.value = false;
        isPlaying.value = true;
        showAt(0);
      } else if (isFollowing.peek() || isPlaying.peek()) {
        isFollowing.value = false;
        isPlaying.value = false;
      } else isPlaying.value = true;
    },
  };
}

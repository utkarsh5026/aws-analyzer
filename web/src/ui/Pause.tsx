/**
 * Holding a live list still while it's read: what's shown stays as it was, new items are still collected, and the
 * button says how many are waiting.
 */

import { Pause, Play } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { cameSince, waitingWords } from "../lib/following";
import { Icon } from "./Icon";
import { GHOST } from "./look";

export interface Paused<T> {
  isPaused: boolean;
  /** What to show: the items as they were when it was paused, else all of them. */
  shown: T[];
  /** The items that came since it was paused. */
  waiting: T[];
  toggle: () => void;
  /** Pauses it, when it isn't already. */
  hold: () => void;
}

/** A list that can be paused while `isLive`; it goes on by itself once it isn't, or when `subject` changes. */
export function usePaused<T>(items: T[], keyOf: (item: T) => string, isLive: boolean, subject: string): Paused<T> {
  const [held, setHeld] = useState<T[] | null>(null);
  useEffect(() => setHeld(null), [isLive, subject]);
  const waiting = useMemo(() => (held ? cameSince(held, items, keyOf) : []), [held, items]);
  return {
    isPaused: held !== null,
    shown: held ?? items,
    waiting,
    toggle: () => setHeld(held ? null : items),
    hold: () => setHeld((now) => now ?? items),
  };
}

const WAITING = "tw:bg-accent! tw:border-accent! tw:text-surface! tw:font-semibold";

interface PauseButtonProps<T> {
  paused: Paused<T>;
  /** What the list holds, one of them: 'line'. */
  noun: string;
  isError: (item: T) => boolean;
}

export function PauseButton<T>({ paused, noun, isError }: PauseButtonProps<T>) {
  const { isPaused, waiting, toggle } = paused;
  const isWaiting = waiting.length > 0;
  const words = isPaused ? waitingWords(waiting.length, waiting.filter(isError).length, noun) : "Pause";
  return (
    <button
      type="button"
      class={`${GHOST} aa-pause${isWaiting ? ` ${WAITING}` : ""}`}
      title={isPaused ? "Go on following" : "Hold the list still while you read; new ones are still collected"}
      onClick={toggle}
    >
      <Icon of={isPaused ? Play : Pause} />
      {words}
    </button>
  );
}

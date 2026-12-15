/**
 * The time now, moved on once a minute while anything on the page shows it, so a label such as '3 min ago' keeps
 * up as the page stays open. Every component shares one timer: it starts when the first one shows and stops when the
 * last one goes.
 */

import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";

const MINUTE_MS = 60_000;

const now = signal(Date.now());
let watchers = 0;
let timer: number | undefined;

function startWatching() {
  watchers += 1;
  if (watchers > 1) return;
  now.value = Date.now();
  timer = window.setInterval(() => {
    now.value = Date.now();
  }, MINUTE_MS);
}

function stopWatching() {
  watchers -= 1;
  if (watchers > 0) return;
  window.clearInterval(timer);
  timer = undefined;
}

/** Milliseconds since the epoch, as of the last minute's tick: the component draws again at each one. */
export function useMinuteClock(): number {
  useEffect(() => {
    startWatching();
    return stopWatching;
  }, []);
  return now.value;
}

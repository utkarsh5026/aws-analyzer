/**
 * What a queue's Right now panel works out from the looks its live stream sends: the stretch of time and the scale its
 * chart covers, when messages failed, where the panel's buttons go, and the page's strip kept in step with it. Pure, so
 * Vitest checks it.
 */

import type { QueueLook, QueueSample, StripNumber } from "../api/messaging";
import type { DayWindow } from "./dayWindow";
import { deadLettersPage, MESSAGING, type MessagingLink } from "./messagingPage";
import { niceTop } from "./overviewCharts";
import { ERRORS_TAB, functionPage, LOGS_TAB } from "./pages";

const SECOND_MS = 1000;
/** The chart covers at least this long, so the first looks don't stretch across it. */
export const FEWEST_SECONDS = 120;
const FEWEST_TOP = 4;
const MOST_READERS = 2;
const WAITING_LABEL = "Waiting now";
const FAILED_LABEL = "Failed for good";

/** The live stream of the queue called `name`. */
export function liveQueueAddress(name: string): string {
  return `api/live/${MESSAGING}/queue?${new URLSearchParams({ name })}`;
}

/** The chart's ends in milliseconds and its highest count. */
export interface LookSpan {
  first: number;
  last: number;
  top: number;
}

/** What the chart covers: every look, and never less than FEWEST_SECONDS. */
export function lookSpan(looks: QueueLook[]): LookSpan {
  const last = Date.parse(looks[looks.length - 1]?.at ?? "") || 0;
  const oldest = Date.parse(looks[0]?.at ?? "") || last;
  const highest = Math.max(0, ...looks.map((look) => Math.max(look.visible, look.in_flight)));
  return {
    first: Math.min(oldest, last - FEWEST_SECONDS * SECOND_MS),
    last,
    top: Math.max(FEWEST_TOP, niceTop(highest)),
  };
}

/** The counts the axis names: none, the top, and the middle when that's a whole number of messages. */
export function lookTicks(top: number): number[] {
  return top % 2 ? [0, top] : [0, top / 2, top];
}

/** Messages that reached the dead-letter queue between one look and the next. */
export interface FailedMark {
  at: string;
  count: number;
}

/** When messages failed: each look whose dead-letter queue held more than the look before it. */
export function failedMarks(looks: QueueLook[]): FailedMark[] {
  const marks: FailedMark[] = [];
  let before: number | null = null;
  for (const look of looks) {
    if (look.dead === null) continue;
    if (before !== null && look.dead > before) marks.push({ at: look.at, count: look.dead - before });
    before = look.dead;
  }
  return marks;
}

/** The look nearest a moment (milliseconds), null when there's none. */
export function nearestLook(looks: QueueLook[], moment: number): QueueLook | null {
  let best: QueueLook | null = null;
  for (const look of looks) {
    if (!best || Math.abs(Date.parse(look.at) - moment) < Math.abs(Date.parse(best.at) - moment)) best = look;
  }
  return best;
}

/**
 * Where to look next: a function that reads the queue, its errors when messages just failed, else its log; and the
 * failed messages themselves.
 */
export function liveLinks(sample: QueueSample, days: DayWindow): MessagingLink[] {
  const hasFailed = sample.story.failed > 0;
  const links = sample.readers.slice(0, MOST_READERS).map((reader) => ({
    label: hasFailed ? `Why ${reader} failed` : `${reader}'s log`,
    href: functionPage(reader, hasFailed ? ERRORS_TAB : LOGS_TAB),
    isPrimary: false,
  }));
  if (hasFailed && sample.dead_letter_queue) {
    links.push({
      label: `Open ${sample.dead_letter_queue}`,
      href: deadLettersPage(sample.dead_letter_queue, days),
      isPrimary: false,
    });
  }
  return links;
}

/** The page's strip with what waits, and what failed, as the live stream last counted them. */
export function liveStrip(strip: StripNumber[], sample: QueueSample | null): StripNumber[] {
  if (!sample) return strip;
  const { visible, in_flight: working, delayed } = sample;
  return strip.map((number) => {
    if (number.label === FAILED_LABEL && sample.dead !== null) return { ...number, value: sample.dead };
    if (number.label !== WAITING_LABEL) return number;
    return {
      ...number,
      value: sample.is_catcher ? visible + working + delayed : visible,
      note: working ? `${working.toLocaleString("en-US")} being worked on` : "messages",
    };
  });
}

/**
 * When it went wrong, as the Lines page draws it, none of it asking AWS: how each error compares with the time before,
 * the slices a drag covers, the moments under the chart, and from when on every line was read.
 */

import type { EarlierPage, LineBucket, PagePattern, SearchedGroup } from "../api/logs";
import { lineTime, type Slice } from "./logsPage";

const MORE_OFTEN = 2;

/** How an error compares with as much time before: 'new', 'more', 'fewer', 'same', or '' when that isn't known. */
export type Change = "" | "new" | "more" | "fewer" | "same";

export function changeOf(problem: PagePattern, earlier: EarlierPage | null): Change {
  if (!earlier) return "";
  const before = earlier.counts[problem.key] ?? 0;
  if (!before) return earlier.is_whole ? "new" : "";
  if (problem.count >= before * MORE_OFTEN) return "more";
  return before >= problem.count * MORE_OFTEN ? "fewer" : "same";
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/** A length of time in words: '45 minutes', '1 hour', '3 days'. */
export function lengthWords({ start, end }: Slice): string {
  const minutes = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / MS_PER_MINUTE));
  const say = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? "" : "s"}`;
  if (minutes < MINUTES_PER_HOUR * 2 && minutes !== MINUTES_PER_HOUR) return say(minutes, "minute");
  const hours = Math.round(minutes / MINUTES_PER_HOUR);
  return hours < HOURS_PER_DAY * 2 ? say(hours, "hour") : say(Math.round(hours / HOURS_PER_DAY), "day");
}

/** How the errors compare with before, in a sentence; '' until it's known or when there's nothing to say. */
export function changeSentence(problems: PagePattern[], earlier: EarlierPage | null): string {
  if (!earlier || !problems.length) return "";
  const length = lengthWords(earlier).replace(/^1 /, "");
  const fresh = problems.filter((problem) => changeOf(problem, earlier) === "new").length;
  if (fresh === problems.length) {
    return fresh === 1 ? `New: it wasn't logged in the ${length} before` : `None was logged in the ${length} before`;
  }
  if (fresh) return `${fresh} ${fresh === 1 ? "is" : "are"} new: not logged in the ${length} before`;
  return earlier.is_whole ? `All were logged in the ${length} before too` : "";
}

/** The stretch from one slice of the window to another, whichever way it was dragged. */
export function sliceBetween(buckets: LineBucket[], from: number, to: number): Slice | null {
  const first = buckets[Math.min(from, to)];
  const last = buckets[Math.max(from, to)];
  return first && last ? { start: first.start, end: last.end } : null;
}

/** Which slice of `count` a point is over, `x` pixels into a chart `width` wide. */
export function placeAt(x: number, width: number, count: number): number {
  if (width <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/** Whether a slice of the window is inside a stretch. */
export function isInside(bucket: LineBucket, slice: Slice): boolean {
  return Date.parse(bucket.start) >= Date.parse(slice.start) && Date.parse(bucket.end) <= Date.parse(slice.end);
}

/** What was found in a stretch: its lines and its errors. */
export function foundIn(buckets: LineBucket[], slice: Slice): { lines: number; errors: number } {
  const inside = buckets.filter((bucket) => isInside(bucket, slice));
  return {
    lines: inside.reduce((sum, bucket) => sum + bucket.lines, 0),
    errors: inside.reduce((sum, bucket) => sum + bucket.errors, 0),
  };
}

/** The moment from which every line of every log group read is here (ms), or null when that's all of the window. */
export function wholeFrom(groups: SearchedGroup[]): number | null {
  const cut = groups.filter((group) => group.cut_short);
  if (!cut.length) return null;
  return Math.max(
    ...cut.map((group) => (group.covered_from ? Date.parse(group.covered_from) : Number.MAX_SAFE_INTEGER)),
  );
}

/** Whether some errors are new and others aren't, so saying which is worth a tag on each. */
export function tellsNewApart(problems: PagePattern[], earlier: EarlierPage | null): boolean {
  const fresh = problems.filter((problem) => changeOf(problem, earlier) === "new").length;
  return fresh > 0 && fresh < problems.length;
}

const CLOCK_SECONDS_RE = /:\d\d$/;
const SECONDS_MATTER_MS = 10 * MS_PER_MINUTE;

/** A moment as the chart's axis writes it: without its seconds, unless the window is a few minutes long. */
export function axisWords(moment: string, { start, end }: Slice, now: Date): string {
  const words = lineTime(moment, now);
  return Date.parse(end) - Date.parse(start) > SECONDS_MATTER_MS ? words.replace(CLOCK_SECONDS_RE, "") : words;
}

/** How tall a bar of lines stands, 0 to 100: its square root, so one busy slice doesn't flatten the others. */
export function volumeHeight(lines: number, most: number): number {
  return most > 0 ? Math.sqrt(lines / most) * 100 : 0;
}

/** The moments written under the chart, evenly spaced, both ends included. */
export function axisMoments({ start, end }: Slice, count: number): string[] {
  const from = Date.parse(start);
  const step = (Date.parse(end) - from) / (count - 1);
  return Array.from({ length: count }, (_, index) => new Date(from + step * index).toISOString());
}

const DOT_SMALLEST = 5;
const DOT_LARGEST = 15;

/** A dot's width in pixels: its area grows with how many lines it stands for. */
export function dotSize(count: number, most: number): number {
  if (!count) return 0;
  return Math.round(DOT_SMALLEST + (DOT_LARGEST - DOT_SMALLEST) * Math.sqrt(count / Math.max(most, 1)));
}

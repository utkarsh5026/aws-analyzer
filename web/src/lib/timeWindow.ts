/**
 * The time picker's logic, pure: what a tab reads as a `TimeWindow` (a stretch back from now, whole days from one to
 * another, or separate days), read from and written to the address (since=, until=, days=), turned into what the
 * server is asked for, described in words, understood from what someone types ("7d", "yesterday", "nov 3 to nov 9",
 * "nov 9, nov 27"), and laid out as a month of days to click. Every day is a UTC day, as the reports' numbers are.
 * A page that reads whole days, at most so many, or no further back than AWS keeps, says so in `WindowLimits`.
 * Nothing here touches the page or the network; `now` is always passed in.
 */

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
const UNIT_MINUTES_PER_DAY = 1440;
const LONGEST_PRESET = "90d";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 };
const UNIT_WORDS: Record<string, [string, string]> = {
  m: ["minute", "minutes"],
  h: ["hour", "hours"],
  d: ["day", "days"],
  w: ["week", "weeks"],
};
const RELATIVE_RE = /^(\d+)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MOMENT_RE = /^\d{4}-\d{2}-\d{2}T/;
const RANGE_SPLIT_RE = /\s+(?:to|until|through|-|–|—)\s+/;

/** The most separate days one read takes: each is its own read from AWS. */
export const MOST_DAYS = 14;

/**
 * What a tab reads: `recent` is a stretch back from now ('15m', '24h', '7d'); `span` is whole UTC days from `from`
 * to `to`, both included ('2026-11-03' to '2026-11-09'); `days` is separate UTC days, oldest first, and nothing
 * between them.
 */
export type TimeWindow =
  { kind: "recent"; since: string } | { kind: "span"; from: string; to: string } | { kind: "days"; days: string[] };

/**
 * What a page can read. `clock` is how its days are counted: "moments" reads any stretch back from now; "rolling"
 * reads days of 24 hours back from now; "calendar" reads whole UTC days, today's being the last. `mostDays` is the
 * longest window, and `keepsDays` how far back there's anything to read.
 */
export interface WindowLimits {
  clock: "moments" | "rolling" | "calendar";
  mostDays: number;
  keepsDays: number;
}

/** A quick pick: its id, what it's called, its short form beside it, and the window it stands for at `now`. */
export interface Preset {
  id: string;
  label: string;
  short: string;
  group: "recent" | "days";
  window: (now: Date) => TimeWindow;
}

/** A window in words: what the picker's button says, and the line under it. */
export interface WindowWords {
  label: string;
  detail: string;
}

/** What someone typed, understood: the window it means and the sentence saying so, or what went wrong. */
export interface Understood {
  window: TimeWindow | null;
  says: string;
}

/** A day of the month the calendar shows, and how the window being picked marks it. */
export interface DayCell {
  day: string;
  label: string;
  inMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  isTooOld: boolean;
  mark: "" | "start" | "end" | "single" | "inside" | "picked";
  rowStart: boolean;
  rowEnd: boolean;
}

/** A month as the calendar pages through it: the year and the month (0 for January). */
export interface Month {
  year: number;
  month: number;
}

/** The UTC day of a moment, as 'YYYY-MM-DD'. */
export function dayOf(moment: Date | number): string {
  return new Date(moment).toISOString().slice(0, 10);
}

/** The day `count` days after `day` (before, when negative). */
export function addDays(day: string, count: number): string {
  return dayOf(Date.parse(`${day}T00:00:00Z`) + count * MS_PER_DAY);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

function isDay(text: string): boolean {
  const found = ISO_DAY_RE.exec(text);
  return found !== null && dayOf(Date.parse(`${text}T00:00:00Z`) || 0) === text;
}

function unitOf(word: string): string {
  return word.startsWith("mi") || word === "m" ? "m" : (word[0] ?? "");
}

/** '90m', '24h', '7d' or '2w' from what was typed ('90 min', '7 days'), or null when it isn't a stretch of time. */
export function relativeOf(text: string): string | null {
  const found = RELATIVE_RE.exec(text.trim().toLowerCase());
  if (!found) return null;
  const amount = Number(found[1]);
  if (!amount) return null;
  return `${amount}${unitOf(found[2] ?? "")}`;
}

/** How many minutes a stretch like '24h' covers. */
export function relativeMinutes(since: string): number {
  const found = /^(\d+)([mhdw])$/.exec(since);
  if (!found) return 0;
  return Number(found[1]) * (UNIT_MINUTES[found[2] ?? ""] ?? 0);
}

function lastMonth(now: Date): TimeWindow {
  const firstThisMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const lastDay = dayOf(firstThisMonth - MS_PER_DAY);
  return { kind: "span", from: `${lastDay.slice(0, 8)}01`, to: lastDay };
}

/** The quick picks, in the order the picker lists them. */
export const PRESETS: Preset[] = [
  { id: "15m", label: "Last 15 minutes", short: "15m", group: "recent", window: () => recent("15m") },
  { id: "1h", label: "Last hour", short: "1h", group: "recent", window: () => recent("1h") },
  { id: "6h", label: "Last 6 hours", short: "6h", group: "recent", window: () => recent("6h") },
  { id: "24h", label: "Last 24 hours", short: "24h", group: "recent", window: () => recent("24h") },
  { id: "today", label: "Today", short: "", group: "days", window: (now) => span(dayOf(now), dayOf(now)) },
  {
    id: "yesterday",
    label: "Yesterday",
    short: "",
    group: "days",
    window: (now) => span(addDays(dayOf(now), -1), addDays(dayOf(now), -1)),
  },
  { id: "3d", label: "Last 3 days", short: "3d", group: "days", window: () => recent("3d") },
  { id: "7d", label: "Last 7 days", short: "7d", group: "days", window: () => recent("7d") },
  { id: "14d", label: "Last 14 days", short: "14d", group: "days", window: () => recent("14d") },
  { id: "30d", label: "Last 30 days", short: "30d", group: "days", window: () => recent("30d") },
  { id: "90d", label: "Last 90 days", short: "90d", group: "days", window: () => recent("90d") },
  { id: "lastmonth", label: "Last month", short: "", group: "days", window: lastMonth },
];

function recent(since: string): TimeWindow {
  return { kind: "recent", since };
}

function span(from: string, to: string): TimeWindow {
  return from <= to ? { kind: "span", from, to } : { kind: "span", from: to, to: from };
}

/** Whether two windows read the same. */
export function sameWindow(a: TimeWindow, b: TimeWindow): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** How many UTC days a window touches or, for a stretch, how many days of 24 hours it is. */
export function windowDays(window: TimeWindow): number {
  if (window.kind === "days") return window.days.length;
  if (window.kind === "span") return daysBetween(window.from, window.to) + 1;
  return relativeMinutes(window.since) / UNIT_MINUTES_PER_DAY;
}

/** Why a page can't read a window, in a sentence that says what it can ('' when it can). */
export function windowProblem(window: TimeWindow, now: Date, limits: WindowLimits | undefined): string {
  if (!limits) return "";
  const days = windowDays(window);
  if (limits.clock !== "moments" && !Number.isInteger(days)) return "This page reads whole days: try 1d, 3d or 7d.";
  if (days > limits.mostDays) return `This page reads at most ${plural(limits.mostDays, "day")} at a time: pick fewer.`;
  const ends = windowEnds(window, now);
  if (ends && ends.from < oldestDay(now, limits))
    return `That’s too far back: AWS keeps this for ${limits.keepsDays} days.`;
  return "";
}

/** The first day there's anything to read. */
function oldestDay(now: Date, limits: WindowLimits): string {
  return addDays(dayOf(now), -limits.keepsDays);
}

/** The quick picks a page offers: every one it can read, the long ones only where it says how far it goes. */
export function presetsFor(now: Date, limits?: WindowLimits): Preset[] {
  if (!limits) return PRESETS.filter((preset) => preset.id !== LONGEST_PRESET);
  return PRESETS.filter((preset) => {
    if (limits.clock === "calendar" && preset.group === "recent") return false;
    return !windowProblem(preset.window(now), now, limits);
  });
}

/** The quick pick a window is, or null for one picked another way. */
export function presetOf(window: TimeWindow, now: Date): Preset | null {
  return PRESETS.find((preset) => sameWindow(preset.window(now), window)) ?? null;
}

/** Separate days, each a real day, in order, once each. */
export function cleanDays(days: string[]): string[] {
  return [...new Set(days.filter(isDay))].sort();
}

/**
 * The window an address asks for: days= (separate days), since= a day with until= a day (whole days), since= a day
 * alone (from it to today), or since= a stretch ('7d'). `fallback` when it asks for none, or for one it can't read;
 * days= is passed over where a tab reads one stretch (`allowDays` false).
 */
export function windowFromArgs(
  args: Record<string, string>,
  now: Date,
  fallback: string,
  { allowDays = true } = {},
): TimeWindow {
  const days = allowDays ? cleanDays((args.days ?? "").split(",")) : [];
  if (days.length) return { kind: "days", days };
  const since = (args.since ?? "").trim();
  const until = (args.until ?? "").trim();
  if (isDay(since)) return span(since, isDay(until) ? until : dayOf(now));
  if (since === "today" || since === "yesterday") {
    return PRESETS.find((preset) => preset.id === since)?.window(now) ?? recent(fallback);
  }
  return recent(relativeOf(since) ?? fallback);
}

/** The address's options for a window, every one of them, '' for those it doesn't use (so they're dropped). */
export function windowArgs(window: TimeWindow): Record<string, string> {
  if (window.kind === "days") return { since: "", until: "", days: window.days.join(",") };
  if (window.kind === "span") return { since: window.from, until: window.to, days: "" };
  return { since: window.since, until: "", days: "" };
}

/**
 * What the server is asked for: since= a stretch, or since= and until= moments in UTC (until left out when the
 * window reaches today, so the read goes on to now), or days= for separate days.
 */
export function readArgs(window: TimeWindow, now: Date): Record<string, string> {
  if (window.kind === "days") return { days: window.days.join(",") };
  if (window.kind === "recent") return { since: window.since };
  const args: Record<string, string> = { since: `${window.from}T00:00:00Z` };
  if (window.to < dayOf(now)) args.until = `${addDays(window.to, 1)}T00:00:00Z`;
  return args;
}

/** A key that changes whenever the window does, for what's kept per window. */
export function windowKey(window: TimeWindow): string {
  return new URLSearchParams(windowArgs(window)).toString();
}

function monthName(month: number): string {
  const name = MONTHS[month] ?? "";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** 'Nov 3', or 'Nov 3, 2025' for a day in another year than `now`'s. */
export function dayWords(day: string, now: Date): string {
  const [year, month, date] = day.split("-").map(Number);
  const words = `${monthName((month ?? 1) - 1)} ${date}`;
  return year === now.getUTCFullYear() ? words : `${words}, ${year}`;
}

function clock(moment: number): string {
  return new Date(moment).toISOString().slice(11, 16);
}

function momentWords(moment: number, now: Date): string {
  return `${dayWords(dayOf(moment), now)} ${clock(moment)}`;
}

function stretchWords(since: string): string {
  const found = /^(\d+)([mhdw])$/.exec(since);
  if (!found) return since;
  const amount = Number(found[1]);
  const [one, many] = UNIT_WORDS[found[2] ?? ""] ?? ["", ""];
  if (amount === 1) return `Last ${one}`;
  return `Last ${amount} ${many}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What the picker's button says for a window, and the exact times (or days) under it. */
export function describeWindow(window: TimeWindow, now: Date, limits?: WindowLimits): WindowWords {
  if (window.kind === "days") {
    const label =
      window.days.length === 1 ? dayWords(window.days[0] ?? "", now) : `${window.days.length} separate days`;
    return { label, detail: `${window.days.map((day) => dayWords(day, now)).join(", ")} · whole UTC days` };
  }
  const preset = presetOf(window, now);
  if (window.kind === "recent") {
    const label = preset?.label ?? stretchWords(window.since);
    if (limits?.clock === "calendar") {
      const first = windowEnds(window, now, limits)?.from ?? dayOf(now);
      return { label, detail: `${dayWords(first, now)} 00:00 → now · UTC` };
    }
    const from = now.getTime() - relativeMinutes(window.since) * MS_PER_MINUTE;
    return { label, detail: `${momentWords(from, now)} → now · UTC` };
  }
  const reachesToday = window.to >= dayOf(now);
  const end = reachesToday ? "now" : `${dayWords(window.to, now)} 23:59`;
  const sameDay = window.from === window.to;
  const fallback = sameDay ? dayWords(window.from, now) : `${dayWords(window.from, now)} – ${dayWords(window.to, now)}`;
  return { label: preset?.label ?? fallback, detail: `${dayWords(window.from, now)} 00:00 → ${end} · UTC` };
}

/** The sentence under the picker saying what will be read. */
export function readingSentence(window: TimeWindow, now: Date, limits?: WindowLimits): string {
  const { detail } = describeWindow(window, now, limits);
  const times = detail.replace(" · UTC", "");
  if (window.kind === "days") {
    const count = window.days.length;
    return `Reads ${plural(count, "whole day")}, each on its own, and nothing between them (UTC).`;
  }
  if (window.kind === "recent") return `Reads the ${stretchWords(window.since).toLowerCase()}, ${times} (UTC).`;
  return `Reads ${plural(daysBetween(window.from, window.to) + 1, "day")}, ${times} (UTC).`;
}

function monthIndex(word: string): number {
  const short = word.slice(0, 3).toLowerCase();
  const index = MONTHS.indexOf(short);
  return index >= 0 && word.length >= 3 ? index : -1;
}

function latestDayOn(month: number, date: number, now: Date): string | null {
  for (const year of [now.getUTCFullYear(), now.getUTCFullYear() - 1]) {
    const day = `${year}-${String(month + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
    if (isDay(day) && day <= dayOf(now)) return day;
  }
  return null;
}

/** A day from what was typed: '2026-11-28', 'nov 3', '3 nov', 'november 3 2025', 'today' or 'yesterday'. */
export function readDay(text: string, now: Date): string | null {
  const words = text.trim().toLowerCase().replace(/,/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 1 && words[0] === "today") return dayOf(now);
  if (words.length === 1 && words[0] === "yesterday") return addDays(dayOf(now), -1);
  if (words.length === 1 && isDay(words[0] ?? "")) return words[0] ?? null;
  if (words.length < 2 || words.length > 3) return null;
  const [first = "", second = "", third = ""] = words;
  const monthFirst = monthIndex(first) >= 0;
  const month = monthFirst ? monthIndex(first) : monthIndex(second);
  const date = Number(monthFirst ? second : first);
  if (month < 0 || !Number.isInteger(date) || date < 1) return null;
  if (!third) return latestDayOn(month, date, now);
  const day = `${third}-${String(month + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
  return isDay(day) ? day : null;
}

const NOT_UNDERSTOOD = "Try 7d, 90m, yesterday, nov 3 to nov 9";

function understoodSpan(from: string, to: string, now: Date): Understood {
  const window = span(from, to);
  return { window, says: `Understood: ${describeWindow(window, now).label}.` };
}

function understoodDays(parts: string[], now: Date, allowDays: boolean): Understood {
  const days = parts.map((part) => readDay(part, now));
  if (days.some((day) => day === null)) return { window: null, says: `Didn’t catch every day. ${NOT_UNDERSTOOD}.` };
  if (!allowDays) return { window: null, says: "This tab reads one stretch of time: try nov 3 to nov 9." };
  const picked = cleanDays(days as string[]);
  if (picked.length > MOST_DAYS) return { window: null, says: `That’s more than ${MOST_DAYS} days: pick fewer.` };
  const window: TimeWindow = { kind: "days", days: picked };
  return { window, says: `Understood: ${describeWindow(window, now).label}.` };
}

/** What's understood when someone types a time, and what it can't be. */
interface UnderstandOptions {
  allowDays?: boolean;
  limits?: WindowLimits | undefined;
}

/** What someone typed, as a window this page can read, with a sentence saying what was understood (or what to try). */
export function understand(text: string, now: Date, { allowDays = true, limits }: UnderstandOptions = {}): Understood {
  const understood = understoodText(text, now, allowDays);
  const problem = understood.window ? windowProblem(understood.window, now, limits) : "";
  return problem ? { window: null, says: problem } : understood;
}

function understoodText(text: string, now: Date, allowDays: boolean): Understood {
  const typed = text.trim().toLowerCase();
  if (!typed) return { window: null, says: "" };
  const preset = PRESETS.find((each) => each.label.toLowerCase() === typed || each.id === typed);
  if (preset) return { window: preset.window(now), says: `Understood: ${preset.label.toLowerCase()}.` };
  const stretch = relativeOf(typed);
  if (stretch) return { window: recent(stretch), says: `Understood: ${stretchWords(stretch).toLowerCase()}.` };
  const ends = typed.split(RANGE_SPLIT_RE);
  if (ends.length === 2) {
    const from = readDay(ends[0] ?? "", now);
    const to = readDay(ends[1] ?? "", now);
    if (from && to) return understoodSpan(from, to, now);
  }
  const parts = typed.split(/\s*[,;]\s*/).filter(Boolean);
  if (parts.length > 1) return understoodDays(parts, now, allowDays);
  const day = readDay(typed, now);
  if (day) return understoodSpan(day, day, now);
  if (ISO_MOMENT_RE.test(typed)) return { window: null, says: `Pick whole days here. ${NOT_UNDERSTOOD}.` };
  return { window: null, says: `Didn’t catch “${text.trim()}”. ${NOT_UNDERSTOOD}, or nov 3, nov 9.` };
}

/** The days a window covers, as the calendar marks them: its first and last day (a stretch's from its start). */
export function windowEnds(window: TimeWindow, now: Date, limits?: WindowLimits): { from: string; to: string } | null {
  if (window.kind === "days") return null;
  if (window.kind === "span") return { from: window.from, to: window.to };
  if (limits?.clock === "calendar") {
    return { from: addDays(dayOf(now), 1 - Math.ceil(windowDays(window))), to: dayOf(now) };
  }
  const from = dayOf(now.getTime() - relativeMinutes(window.since) * MS_PER_MINUTE);
  return { from, to: dayOf(now) };
}

function markOf(day: string, { window, pending, now, limits }: CalendarLook): DayCell["mark"] {
  if (window.kind === "days") return window.days.includes(day) ? "picked" : "";
  if (pending) return day === pending ? "single" : "";
  const ends = windowEnds(window, now, limits);
  if (!ends) return "";
  if (ends.from === ends.to) return day === ends.from ? "single" : "";
  if (day === ends.from) return "start";
  if (day === ends.to) return "end";
  return day > ends.from && day < ends.to ? "inside" : "";
}

/** Where the calendar opens: the month a range starts in, or the one the last separate day is in. */
export function monthOfWindow(window: TimeWindow, now: Date): Month {
  const anchor = window.kind === "days" ? window.days[window.days.length - 1] : windowEnds(window, now)?.from;
  const day = anchor ?? dayOf(now);
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) - 1 };
}

/** The month before or after (`step` -1 or 1). */
export function stepMonth(at: Month, step: number): Month {
  const index = at.year * 12 + at.month + step;
  return { year: Math.floor(index / 12), month: index % 12 };
}

/** 'November 2026'. */
export function monthTitle(at: Month): string {
  return new Date(Date.UTC(at.year, at.month, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** What the calendar marks: the window being picked, the first day clicked of a range, and what can be read. */
export interface CalendarLook {
  window: TimeWindow;
  pending: string | null;
  now: Date;
  limits?: WindowLimits | undefined;
}

/**
 * The calendar's days for a month, in weeks from Monday: the days of the weeks it touches (the other months' dimmed),
 * each marked by the window being picked (or the first day clicked of a range, `pending`).
 */
export function monthCells(at: Month, look: CalendarLook): DayCell[] {
  const first = Date.UTC(at.year, at.month, 1);
  const leading = (new Date(first).getUTCDay() + 6) % DAYS_PER_WEEK;
  const inMonth = new Date(Date.UTC(at.year, at.month + 1, 0)).getUTCDate();
  const total = Math.ceil((leading + inMonth) / DAYS_PER_WEEK) * DAYS_PER_WEEK;
  const today = dayOf(look.now);
  const oldest = look.limits ? oldestDay(look.now, look.limits) : "";
  const start = dayOf(first - leading * MS_PER_DAY);
  return Array.from({ length: total }, (_, index) => {
    const day = addDays(start, index);
    return {
      day,
      label: String(Number(day.slice(8))),
      inMonth: Number(day.slice(5, 7)) - 1 === at.month,
      isToday: day === today,
      isFuture: day > today,
      isTooOld: day < oldest,
      mark: markOf(day, look),
      rowStart: index % DAYS_PER_WEEK === 0,
      rowEnd: index % DAYS_PER_WEEK === DAYS_PER_WEEK - 1,
    };
  });
}

/** Separate days with `day` added, or taken out when it's there already; null past `MOST_DAYS`. */
export function toggleDay(days: string[], day: string): string[] | null {
  if (days.includes(day)) return days.filter((each) => each !== day);
  if (days.length >= MOST_DAYS) return null;
  return cleanDays([...days, day]);
}

/** A range after a click on `day`: the first click starts it (`pending`), the second ends it. */
export function clickRange(pending: string | null, day: string): { window: TimeWindow | null; pending: string | null } {
  if (pending === null) return { window: null, pending: day };
  return { window: span(pending, day), pending: null };
}

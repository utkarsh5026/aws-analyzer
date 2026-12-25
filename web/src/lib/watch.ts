/**
 * What the Watch tab says about the watched things, as plain data: the wall's headline, the line on Home, the order
 * of the tiles, which thing an address is about, and what's news since the page last heard. Nothing here names a
 * service: what can be watched, and the addresses that show it, come from the server with the wall.
 */

import type { Tile, TileChart, TileWait, Wall, WatchEvent, WatchedKind } from "../api/watch";
import type { Route } from "./route";

export const WATCH_PAGE = "watch";
const NAMED_AT_MOST = 2;
const FEWEST_CENTS = 0.01;

/** A thing the page shows that can be watched. */
export interface Watchable {
  kind: string;
  name: string;
}

/** The tiles that need attention. */
export function failingTiles(wall: Wall | null): Tile[] {
  return wall?.tiles.filter((tile) => tile.reading.state === "bad") ?? [];
}

function countIn(tiles: Tile[], state: Tile["reading"]["state"]): number {
  return tiles.filter((tile) => tile.reading.state === state).length;
}

function things(count: number): string {
  return count === 1 ? "1 thing" : `${count} things`;
}

function failingWords(failing: Tile[], total: number): string {
  const verb = failing.length === 1 ? "needs" : "need";
  if (failing.length > NAMED_AT_MOST) return `${failing.length} of ${total} need attention`;
  return `${failing.map((tile) => tile.shown).join(" and ")} ${verb} attention`;
}

/** The wall in one sentence: what needs attention, by name when it's one or two, else that everything is fine. */
export function headline(wall: Wall): string {
  const { tiles } = wall;
  if (!tiles.length) return "Nothing watched yet";
  const failing = failingTiles(wall);
  if (failing.length) return failingWords(failing, tiles.length);
  if (countIn(tiles, "reading") === tiles.length) return `Reading ${things(tiles.length)}…`;
  const unread = countIn(tiles, "unread");
  if (unread) return `Couldn't read ${things(unread)}`;
  const uneasy = countIn(tiles, "warn");
  if (uneasy) return `Nothing failing, ${uneasy} worth a look`;
  return tiles.length === 1 ? `${tiles[0]?.shown} is fine` : `All ${tiles.length} are fine`;
}

/** Home's line about the watched things ('Watching 5: 1 needs attention'), '' when nothing is watched. */
export function homeLine(wall: Wall | null): string {
  if (!wall?.tiles.length) return "";
  const failing = failingTiles(wall).length;
  const start = `Watching ${wall.tiles.length}`;
  if (failing) return `${start}: ${failing} ${failing === 1 ? "needs" : "need"} attention`;
  const isFine = wall.tiles.every((tile) => tile.reading.state === "ok" || tile.reading.state === "quiet");
  return isFine ? `${start}: all fine` : start;
}

/** The tiles as the wall lays them out: what needs attention first, the rest in the order they were added. */
export function orderedTiles(tiles: Tile[]): Tile[] {
  const isBad = (tile: Tile) => tile.reading.state === "bad";
  return [...tiles.filter(isBad), ...tiles.filter((tile) => !isBad(tile))];
}

/** The thing an address shows, when it's one that can be watched. */
export function thingOf(route: Route, kinds: WatchedKind[]): Watchable | null {
  const place = `${route.service}/${route.command}`;
  const kind = kinds.find((each) => each.pages.includes(place));
  const name = route.name || route.args.name || "";
  return kind && name ? { kind: kind.kind, name } : null;
}

const ARN_REGION = 3;

/** A name, and the region when it's an ARN's ('' for a plain name, which is in the server's own region). */
function nameAndRegion(name: string): { name: string; region: string } {
  if (!name.startsWith("arn:")) return { name, region: "" };
  const parts = name.split(":");
  return { name: parts.at(-1) ?? name, region: parts[ARN_REGION] ?? "" };
}

/** The tile that watches a thing, whichever way it's named; `home` is the region a plain name is in. */
export function tileOf(wall: Wall | null, thing: Watchable, home: string): Tile | undefined {
  const asked = nameAndRegion(thing.name);
  return wall?.tiles.find((tile) => {
    if (tile.kind !== thing.kind) return false;
    if (tile.name === thing.name) return true;
    return tile.shown === asked.name && tile.region === (asked.region || home);
  });
}

/** What an event is about: a thing, or one of the things waited for about it, which are told apart. */
export function eventKey(event: WatchEvent): string {
  return event.wait ? `${event.tile_id} ${event.wait}` : event.tile_id;
}

/** What an event says as a notice: its title, the line under it, and whether it's bad news. */
export function noticeWords(event: WatchEvent): { title: string; more: string; isBad: boolean } {
  if (event.what === "recovered") return { title: `${event.shown} is back to normal`, more: event.says, isBad: false };
  const isBad = event.what === "started" || event.is_bad;
  return { title: `${event.shown}: ${event.says}`, more: event.more, isBad };
}

/** Whether anything watched is still waited for. */
export function isWaiting(wall: Wall | null): boolean {
  return wall?.tiles.some((tile) => tile.waits.some((wait) => !wait.done_at)) ?? false;
}

/** The wait of a thing that's still on, when it was asked for. */
export function pendingWait(tile: Tile | undefined, key: string, about = ""): TileWait | undefined {
  return tile?.waits.find((wait) => wait.key === key && wait.about === about && !wait.done_at);
}

/** A wait in a line: 'Telling you when it's empty', or how it ended and when. */
export function waitWords(wait: TileWait): { lead: string; more: string } {
  if (!wait.done_at) return { lead: `Telling you when ${wait.label}`, more: wait.says };
  return { lead: wait.says, more: `at ${dayWords(wait.done_at)}${clockAt(wait.done_at)}` };
}

/** What's news since `heard` (an event's time, '' for never): the newest event of each thing, oldest first. */
export function newsSince(events: WatchEvent[], heard: string): WatchEvent[] {
  const newest = new Map<string, WatchEvent>();
  for (const event of events) {
    if (heard && Date.parse(event.at) <= Date.parse(heard)) continue;
    newest.delete(eventKey(event));
    newest.set(eventKey(event), event);
  }
  return [...newest.values()];
}

/** What watching costs, in words: 'about $0.14 for 8 hours'. */
export function costWords(wall: Wall): string {
  const amount = wall.cost < FEWEST_CENTS ? "under $0.01" : `about $${wall.cost.toFixed(2)}`;
  return `${amount} for ${wall.cost_hours} hours`;
}

export const CLOCK_MINUTES = 60;
const MINUTE_MS = 60_000;
const TICK_EVERY = 15;
const MS_PER_SECOND = 1000;

function rounded(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 });
}

/** A metric's value with its unit: '11', '4.2 s', '320 ms', '3 min', '61%'. */
export function amountWords(value: number, unit: string): string {
  if (unit === "%") return `${rounded(value)}%`;
  if (unit === "ms" && value < MS_PER_SECOND) return `${Math.round(value)} ms`;
  const seconds = unit === "ms" ? value / MS_PER_SECOND : value;
  if (unit !== "ms" && unit !== "s") return `${rounded(value)}${unit ? ` ${unit}` : ""}`;
  return seconds < 120 ? `${rounded(seconds)} s` : `${rounded(seconds / 60)} min`;
}

/** The moment a minute of the clock starts, ISO 8601. */
export function momentOf(clock: string, minute: number): string {
  return new Date(Date.parse(clock) + minute * MINUTE_MS).toISOString();
}

/** The minute of the clock a moment is in, null when it isn't within the hour. */
export function minuteOf(clock: string, moment: string): number | null {
  const minute = Math.floor((Date.parse(moment) - Date.parse(clock)) / MINUTE_MS);
  return minute >= 0 && minute < CLOCK_MINUTES ? minute : null;
}

/** A moment on the reader's clock: '14:02'. */
export function clockAt(iso: string): string {
  const at = new Date(iso);
  return [at.getHours(), at.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

/** The quarters of an hour within the clock, each with its minute and the time to write there. */
export function clockTicks(clock: string): { minute: number; label: string }[] {
  const all = Array.from({ length: CLOCK_MINUTES }, (_, minute) => ({ minute, at: momentOf(clock, minute) }));
  return all
    .filter(({ at }) => new Date(at).getMinutes() % TICK_EVERY === 0)
    .map(({ minute, at }) => ({ minute, label: clockAt(at) }));
}

/** The day of a moment that isn't today's, before its time: '2 Oct, '. */
function dayWords(iso: string): string {
  const at = new Date(iso);
  if (at.toDateString() === new Date().toDateString()) return "";
  return `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, `;
}

/** When a thing's trouble began, in words: 'Failing since 14:02', or when Watch noticed when that isn't known. */
export function beganWords(tile: Tile): string {
  if (tile.reading.state !== "bad") return "";
  if (tile.began) return `Since ${dayWords(tile.began)}${clockAt(tile.began)}${tile.began_earlier ? " or before" : ""}`;
  return tile.since ? `Noticed at ${clockAt(tile.since)}` : "";
}

/** What a chart counts, without what its colours mean: 'calls a minute'. */
export function countedWords(chart: TileChart): string {
  return chart.label.split(",")[0] ?? "";
}

/** Live follows this many log groups at once (FOLLOWED_GROUPS in server/feeds.py). */
export const FOLLOWED_MOST = 10;

/** The log groups to read together, those of what needs attention first, and how many didn't fit. */
export function followedGroups(tiles: Tile[]): { groups: string[]; left: number } {
  const all = [...new Set(orderedTiles(tiles).flatMap((tile) => tile.log_groups))];
  return { groups: all.slice(0, FOLLOWED_MOST), left: Math.max(0, all.length - FOLLOWED_MOST) };
}

/** Which lines to read: of these log groups, only the errors or all, in the last hour or one minute (its start). */
export interface LinesWanted {
  groups: string[];
  errorsOnly: boolean;
  minute: string | null;
}

function linesArgs({ groups, errorsOnly }: LinesWanted): Record<string, string> {
  return { groups: groups.join(","), ...(errorsOnly ? { errors: "true" } : {}) };
}

/** Where the lines already written are read from. */
export function writtenAddress(wanted: LinesWanted): string {
  const when: Record<string, string> = wanted.minute
    ? { since: wanted.minute, until: new Date(Date.parse(wanted.minute) + MINUTE_MS).toISOString() }
    : { since: "1h" };
  return `api/cloudwatch_logs/lines?${new URLSearchParams({ ...when, ...linesArgs(wanted) })}`;
}

/** Where the new lines are followed. */
export function followedAddress(wanted: LinesWanted): string {
  return `api/live/cloudwatch_logs/lines?${new URLSearchParams(linesArgs(wanted))}`;
}

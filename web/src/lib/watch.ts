/**
 * What the Watch tab says about the watched things, as plain data: the wall's headline, the line on Home, the order
 * of the tiles, which thing an address is about, and what's news since the page last heard. Nothing here names a
 * service: what can be watched, and the addresses that show it, come from the server with the wall.
 */

import type { Tile, TileChart, Wall, WatchEvent, WatchedKind } from "../api/watch";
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

/** What's news since `heard` (an event's time, '' for never): the newest event of each thing, oldest first. */
export function newsSince(events: WatchEvent[], heard: string): WatchEvent[] {
  const newest = new Map<string, WatchEvent>();
  for (const event of events) {
    if (heard && Date.parse(event.at) <= Date.parse(heard)) continue;
    newest.delete(event.tile_id);
    newest.set(event.tile_id, event);
  }
  return [...newest.values()];
}

/** What watching costs, in words: 'about $0.14 for 8 hours'. */
export function costWords(wall: Wall): string {
  const amount = wall.cost < FEWEST_CENTS ? "under $0.01" : `about $${wall.cost.toFixed(2)}`;
  return `${amount} for ${wall.cost_hours} hours`;
}

function rounded(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 });
}

/** One minute of a chart in words: '3 min ago: 11, 6 failed'. */
export function minuteWords(chart: TileChart, place: number): string {
  const ago = chart.values.length - 1 - place;
  const when = ago === 0 ? "This minute" : `${ago} min ago`;
  const value = chart.values[place] ?? null;
  if (value === null) return `${when}: nothing`;
  const bad = chart.bad[place] ?? 0;
  return `${when}: ${rounded(value)}${bad ? `, ${rounded(bad)} failed` : ""}`;
}

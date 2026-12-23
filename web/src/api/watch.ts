/** The wall of watched things, as GET, POST and DELETE /api/watch answer it (server/watch/model.py). */

export type WatchState = "bad" | "warn" | "ok" | "quiet" | "reading" | "unread";

/** A tile's chart: a value a minute, oldest first, null for a minute CloudWatch has nothing for. */
export interface TileChart {
  shape: "bars" | "line";
  values: (number | null)[];
  /** What it counts ('calls a minute, failed ones in red'). */
  label: string;
  /** The bad part of each bar. */
  bad: number[];
}

/** What a thing's numbers say now. */
export interface TileReading {
  state: WatchState;
  says: string;
  more: string;
  chart: TileChart | null;
  links: { label: string; href: string }[];
}

/** One watched thing. */
export interface Tile {
  id: string;
  kind: string;
  /** The name it was added by: a name or an ARN. */
  name: string;
  /** The name to show. */
  shown: string;
  service: string;
  /** What it is ('Lambda function'). */
  title: string;
  region: string;
  href: string;
  reading: TileReading;
  /** Since when it needs attention, ISO 8601. */
  since: string | null;
  read_at: string | null;
}

/** Something that started needing attention, or came back to normal. */
export interface WatchEvent {
  what: "started" | "recovered";
  tile_id: string;
  shown: string;
  service: string;
  says: string;
  more: string;
  /** ISO 8601. */
  at: string;
}

/** A kind of thing that can be watched, and the 'service/command' addresses that show one. */
export interface WatchedKind {
  kind: string;
  service: string;
  title: string;
  pages: string[];
}

export interface Wall {
  tiles: Tile[];
  events: WatchEvent[];
  kinds: WatchedKind[];
  most: number;
  /** What reading CloudWatch for these costs for `cost_hours` hours, in USD. */
  cost: number;
  cost_hours: number;
  read_at: string | null;
  /** Why the last read of CloudWatch failed, '' when it didn't. */
  problem: string;
}

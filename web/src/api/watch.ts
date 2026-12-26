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

/** One of a thing's metrics, a value a minute on the wall's clock. */
export interface TileNumber {
  label: string;
  /** 'ms', 's' or '' for a count. */
  unit: string;
  values: (number | null)[];
  is_trouble: boolean;
}

/** Something that happened to a thing within the hour. */
export interface TileMark {
  what: "changed" | "started" | "recovered";
  at: string;
  says: string;
}

/** Something to be told about once: "Tell me when it's empty". */
export interface TileWait {
  id: string;
  key: string;
  /** What it's about besides the watched thing: an execution's ARN, else ''. */
  about: string;
  /** What finishes "Tell me when ...". */
  label: string;
  asked: string;
  /** How far it is ('3 messages left'), or how it ended. */
  says: string;
  is_bad: boolean;
  /** When it was over, null while it's waited for. */
  done_at: string | null;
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
  /** When Watch noticed it needs attention, ISO 8601. */
  since: string | null;
  read_at: string | null;
  /** When its trouble began, as far as that's known: then or before when `began_earlier`. */
  began: string | null;
  began_earlier: boolean;
  numbers: TileNumber[];
  marks: TileMark[];
  /** The log groups it writes to, in the server's region. */
  log_groups: string[];
  waits: TileWait[];
}

/** Something that started needing attention, came back to normal, or was waited for and is over. */
export interface WatchEvent {
  what: "started" | "recovered" | "told";
  tile_id: string;
  shown: string;
  service: string;
  says: string;
  more: string;
  /** ISO 8601. */
  at: string;
  /** The wait that's over, '' for the others. */
  wait: string;
  is_bad: boolean;
  /** What the notification centre keeps it as, '' when it keeps nothing of it. */
  notification: string;
}

/** A kind of thing that can be watched, and the 'service/command' addresses that show one. */
export interface WatchedKind {
  kind: string;
  service: string;
  title: string;
  pages: string[];
  /** What "Tell me when..." offers for one. */
  waits: { key: string; label: string }[];
}

/** A wall saved under a name. */
export interface WatchSet {
  name: string;
  /** Its things' names. */
  things: string[];
  /** Whether it was the last one opened or saved. */
  is_open: boolean;
  /** Whether the wall has changed since, for the open one. */
  is_changed: boolean;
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
  /** The first minute of the hour every lane is drawn on, ISO 8601. */
  clock: string | null;
  /** What began when, and which went first: what matters most in it, then the rest; both '' when there's nothing. */
  story: { lead: string; rest: string };
  sets: WatchSet[];
  /** The names on the wall that are in no set, and would leave it when one is opened. */
  unsaved: string[];
  /** Changes whenever the notification centre does. */
  notified: string;
}

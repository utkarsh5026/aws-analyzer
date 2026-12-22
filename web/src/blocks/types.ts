/**
 * The report blocks the page draws with its own components, as _kit/blockjson.py sends them. A block of any other
 * kind comes as "html" (its HTML, drawn by the server) and is drawn as that.
 */

import type { Block } from "../api/types";

/** A call a report names, as the page acts on it: a command with literal arguments, an AWS CLI command, or text. */
export interface Action {
  call: string;
  command?: string;
  args?: unknown[];
  kwargs?: Record<string, unknown>;
  /** True for an AWS CLI command: copied, never run. */
  cli?: boolean;
}

/** One piece of a sentence the tool wrote: text, an amount of money to stress, or a call. */
export type Part = { text: string } | { money: string } | { call: string; action: Action };

export type Tone = "" | "ok" | "warn" | "bad";

export interface TitleBlock {
  kind: "title";
  text: string;
  sub: string;
  sub_parts: Part[];
  badge: string;
}

export interface Card {
  label: string;
  value: string;
  tone: Tone;
}

export interface CardsBlock {
  kind: "cards";
  items: Card[];
}

export interface NoteBlock {
  kind: "note";
  text: string;
  level: string;
  /** What the sentence says first, in bold ('Versioning is on:'); empty when it has no lead. */
  lead: Part[];
  body: Part[];
}

export interface Finding {
  level: string;
  message: string;
  headline: Part[];
  points: Part[][];
}

export interface FindingsBlock {
  kind: "findings";
  items: Finding[];
  empty: string;
}

export interface VerdictBlock {
  kind: "verdict";
  headline: string;
  detail: string;
  tone: Tone;
  headline_parts: Part[];
  detail_parts: Part[];
}

export interface NextStep {
  call: string;
  why: string;
  why_parts: Part[];
  action: Action;
}

export interface NextBlock {
  kind: "next";
  title: string;
  items: NextStep[];
}

export interface TextBlock {
  kind: "text";
  text: string;
  title: string;
  wrap: boolean;
  code: boolean;
  collapsed: boolean;
}

/**
 * A table cell: its value, a coloured status, a link (its address '' when it doesn't open over http(s)), a cell the
 * server draws as HTML (one with no JSON drawing yet), or a thing's name with the call about it, a link to its page.
 */
export type Cell =
  | string
  | number
  | boolean
  | null
  | { text: string; tone: Tone }
  | { text: string; link: string }
  | { text: string; html: string }
  | { text: string; action: Action };

/** How a column's first sort goes, as the server read its cells. */
export type SortKind = "number" | "age" | "date" | "text";

export interface TableBlock {
  kind: "table";
  title: string;
  title_parts: Part[];
  headers: string[];
  rows: Cell[][];
  /** The cells of the columns that hold the tool's sentences, as parts, by column number. */
  prose: Record<string, Part[][]>;
  bars: number[] | null;
  bar_label: string;
  tree: boolean;
  /** How many rows to show before "Show all" (0: every one). */
  max_rows: number;
  code_cols: number[];
  path_cols: number[];
  prose_cols: number[];
  collapsed: boolean;
  sortable: boolean;
  /** What each cell sorts by (bytes, dollars, seconds, a date's text), null to sort it by its text. */
  sort_values: (number | string | null)[][];
  sort_kinds: SortKind[];
}

export interface TabsBlock {
  kind: "tabs";
  tabs: { name: string; blocks: Block[] }[];
}

/** A block the server drew as HTML: one with no component yet, or a chart (which also sends its fields). */
export interface HtmlBlock {
  kind: string;
  html: string;
  /** The block's class name without its underscore ('Wiring'), for "html" blocks. */
  block?: string;
}

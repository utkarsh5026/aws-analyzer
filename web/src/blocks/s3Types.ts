/**
 * The S3 report blocks the page draws with its own components, as s3/blocks.py's JSON drawings send them: a picture,
 * a sound or video, a PDF's pages, a document laid out, a treemap of where the space goes, and the overview's fixes
 * and grid of checks. A preview's table comes as a "table" block and a link as a "link" one (types.ts, bedrockTypes.ts).
 */

import type { Part } from "./types";

/** A picture from a file: its bytes in base64 ('' when a browser can't show its type), what it is, its pixels. */
export interface Picture {
  label: string;
  alt: string;
  mime: string;
  data: string;
  size: string;
  width: number;
  height: number;
}

export interface ImageBlock {
  kind: "image";
  mime: string;
  data: string;
  size: string;
}

export interface MediaBlock {
  kind: "media";
  media: "audio" | "video";
  url: string;
  mime: string;
}

export interface PagesBlock {
  kind: "pages";
  title: string;
  pictures: Picture[];
}

/** One piece of a document, in reading order. */
export type FlowItem =
  | { role: "li"; text: string; numbered: boolean }
  | { role: "table"; rows: string[][] }
  | { role: "picture"; picture: Picture }
  | { role: string; text: string };

export interface FlowBlock {
  kind: "flow";
  title: string;
  items: FlowItem[];
}

export interface TreemapPart {
  label: string;
  amount: number;
  text: string;
  is_rest: boolean;
}

export interface TreemapBlock {
  kind: "treemap";
  parts: TreemapPart[];
  total_text: string;
  title: string;
  note: string;
}

export interface Fix {
  number: number;
  key: string;
  title: string;
  severity: string;
  why_parts: Part[];
  call_parts: Part[];
  /** 'clears 3 warnings in 3 buckets'. */
  clears: string;
  /** How many warnings it clears. */
  warnings: number;
  /** How many buckets it covers (buckets lists the first few). */
  bucket_count: number;
  /** The first few bucket names, then '+N more'. */
  buckets: string[];
}

export interface FixesBlock {
  kind: "fixes";
  title: string;
  title_parts: Part[];
  items: Fix[];
}

export interface GridCheck {
  column: string;
  /** 'bad', 'warn', 'unknown' (couldn't be read) or 'ok'. */
  state: string;
  word: string;
  reason: string;
}

export interface GridRow {
  bucket: string;
  region: string;
  checks: GridCheck[];
  size: string;
  cost: string;
  /** Its share of the account's size, 0 to 1. */
  share: number;
}

export interface CheckGridBlock {
  kind: "check_grid";
  title: string;
  title_parts: Part[];
  columns: string[];
  rows: GridRow[];
  passing: GridRow[];
  passing_line: string;
  more: number;
}

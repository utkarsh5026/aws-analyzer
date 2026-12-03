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

/** The principals of one statement that share an account (or are AWS services, or everyone). */
export interface WhoGroup {
  /** 'this account', 'another account', 'account', 'AWS services' or 'everyone'. */
  label: string;
  account: string;
  names: string[];
  /** 'warn' (another account that can change data), 'bad' (anyone on the internet) or ''. */
  tone: string;
  /** '6 roles', '' for everyone. */
  counted: string;
}

/** One policy statement as a sentence and its parts. */
export interface StatementSummary {
  sid: string;
  effect: string;
  sentence: string;
  groups: WhoGroup[];
  reads: string[];
  changes: string[];
  where: string[];
  conditions: string[];
  /** What the statement lists that another of its entries already covers: it changes nothing. */
  covered_actions: string[];
  covered_resources: string[];
  tone: string;
}

export interface PolicyStatementsBlock {
  kind: "policy_statements";
  title: string;
  title_parts: Part[];
  statements: StatementSummary[];
}

export interface AccessColumn {
  key: string;
  title: string;
  /** Whether this kind of action changes data (drawn in the warning colour when allowed). */
  changes: boolean;
}

/** One principal in the who-can-do-what grid, a cell per column: 'allow', 'if', 'deny' or ''. */
export interface AccessRow {
  group: string;
  account: string;
  name: string;
  text: string;
  kind: string;
  cells: string[];
  where: string[];
  where_text: string;
  sids: string[];
  tone: string;
}

export interface AccessGroup {
  group: string;
  account: string;
  counted: string;
  rows: AccessRow[];
}

export interface AccessGridBlock {
  kind: "access_grid";
  title: string;
  title_parts: Part[];
  columns: AccessColumn[];
  groups: AccessGroup[];
  notes: Part[][];
}

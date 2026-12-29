/**
 * What a DynamoDB table's page reads: the table (GET /api/dynamodb/tables/<table>, server/ddb_pages.py), a page of its
 * items (GET /api/dynamodb/items/<table>), one item whole (GET /api/dynamodb/item/<table>, server/ddb_items.py) and what a
 * sample of its items looks like (GET /api/dynamodb/schema/<table>, server/ddb_schema.py), a SELECT's items (GET
 * /api/dynamodb/partiql/<table>, server/ddb_sql.py), the best way to ask for some items (GET
 * /api/dynamodb/advice/<table>, server/ddb_advice.py) and a read of many items (POST /api/dynamodb/reads, server/ddb_reads.py).
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { Plain, Special } from "../lib/payload/types";
import type { PageFinding } from "./errors";

export interface PageTable {
  name: string;
  arn: string;
  region: string;
  status: string;
  created: string | null;
  on_demand: boolean;
  /** DynamoDB's own estimates, refreshed about every 6 hours. */
  items: number | null;
  size_bytes: number | null;
  average_item_bytes: number | null;
  /** The attribute items expire by, '' without time to live. */
  ttl_attribute: string;
  /** Dollars per read unit; null on provisioned capacity. */
  read_price: number | null;
}

export interface TableUsage {
  hours: number;
  read_units: number;
  write_units: number;
  hourly_reads: number[];
  hourly_writes: number[];
  /** The busiest period, in units a second. */
  peak_reads: number;
  peak_writes: number;
  read_capacity: number | null;
  write_capacity: number | null;
  read_throttles: number;
  write_throttles: number;
}

/** One way to ask for items: the table's own key (`index` '') or an index's. */
export interface AccessPath {
  index: string;
  kind: string;
  partition_key: string;
  partition_type: string;
  sort_key: string;
  sort_type: string;
  projection: string;
  items: number | null;
  size_bytes: number | null;
  capacity: string;
  state: string;
  /** What it used and had throttled in the day read; null when CloudWatch wasn't read, or for a local index. */
  read_units: number | null;
  write_units: number | null;
  throttles: number | null;
}

export interface TableCostPart {
  label: string;
  monthly: number;
  basis: string;
}

export interface TablePage {
  table: PageTable;
  read_at: string;
  verdict: { headline: string; detail: string; tone: string };
  usage: TableUsage | null;
  paths: AccessPath[];
  findings: PageFinding[];
  passing: string[];
  cost: TableCostPart[];
  monthly: number;
  settings: { label: string; value: string }[];
  tags: Record<string, string>;
  errors: Record<string, string>;
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
  /** The days its traffic is of, and the last of them when they're over. */
  days: number;
  until: string | null;
}

export interface ItemCell {
  type: string;
  text: string;
}

export interface ItemRow {
  /** The item's key as DynamoDB JSON, which opens it. */
  key: string;
  size: number;
  cells: Record<string, ItemCell>;
  /** The values that may hold more than a cell shows, whole. */
  whole: Record<string, Plain>;
  /** The attributes too big to send with the rest of the page. */
  left_out: string[];
}

export interface ItemsPage {
  operation: string;
  keys: string[];
  columns: string[];
  rows: ItemRow[];
  scanned: number;
  read_units: number;
  cost: number | null;
  /** What the next page starts from, '' at the end. */
  next: string;
  call: string;
  /** The same read as code to copy, none for a sample. */
  snippets?: Snippet[];
}

/** One way to write a read in a program: 'python', 'shell' or 'javascript', which colours it. */
export interface Snippet {
  language: string;
  label: string;
  code: string;
}

/** What trying a way took; `is_partial` when it stopped before the end, so the real read takes more. */
export interface MeasuredWay {
  items: number;
  scanned: number;
  read_units: number;
  is_partial: boolean;
}

/** A way to ask for some items: by a key ('get', 'query'), or reading the whole table ('scan'). */
export interface AdvisedWay {
  kind: string;
  index: string;
  /** What DynamoDB finds the items by, checks after reading them, and leaves to the program, in words. */
  keys: string[];
  filters: string[];
  in_code: string[];
  is_ordered: boolean;
  notes: string[];
  measured: MeasuredWay | null;
  asked: { index: string; partition: string; op: string; sort: string; descending: boolean; where: string };
  snippets: Snippet[];
}

/** An index that would answer it: what it would hold and cost, and the command that creates it. */
export interface IndexIdea {
  name: string;
  partition_key: string;
  partition_type: string;
  sort_key: string;
  sort_type: string;
  items: number;
  size_bytes: number;
  storage_monthly: number;
  /** Null when CloudWatch wasn't read. */
  writes_monthly: number | null;
  build_cost: number;
  command: string;
  notes: string[];
}

export interface AdvicePage {
  verdict: { headline: string; detail: string; tone: string };
  ways: AdvisedWay[];
  refused: { index: string; why: string }[];
  scan_units: number | null;
  scan_cost: number | null;
  index: IndexIdea | null;
  no_index: string;
  index_snippets: Snippet[];
  attributes: string[];
  /** The read units the advice itself used. */
  spent: number;
}

export interface ItemField {
  name: string;
  type: string;
  role: string;
  value: Plain;
  /** The sets and bytes in it, by the path to each. */
  special: { path: string[]; kind: Special }[];
}

export interface OneItem {
  size: number;
  fields: ItemField[];
  /** The other items that share a key value with this one, on the table ('') or an index. */
  paths: { index: string; attribute: string; value: string }[];
  json: string;
  call: string;
  snippets: Snippet[];
}

/** Items whose keys have the same shape ('ORDER#<number>'), and the conditions that find them (none when nothing can). */
export interface ItemKind {
  label: string;
  items: number;
  size: number;
  conditions: { attribute: string; op: string; value: string }[];
}

/** One attribute, or a field of a map (`path` 'address.city', `depth` 1), across the sampled items. */
export interface SchemaAttribute {
  path: string;
  name: string;
  depth: number;
  /** What it does for the table: 'partition key', 'by-status key', 'expiry'. */
  roles: string[];
  /** Its types, the most common first: 'S', 'string', and in how many items. */
  types: { code: string; name: string; items: number }[];
  items: number;
  /** How many items of each kind have it, in the kinds' order. */
  by_kind: number[];
  distinct: number;
  is_distinct_capped: boolean;
  /** Its most common values, when it takes few of them; else see `examples`. */
  values: { text: string; items: number }[];
  examples: string[];
  span: string;
  empty: number;
}

export interface SchemaPage {
  read_at: string;
  sampled: number;
  items_about: number | null;
  is_whole: boolean;
  read_units: number;
  cost: number | null;
  average_size: number;
  largest_size: number;
  verdict: { headline: string; detail: string; tone: string };
  kinds: ItemKind[];
  attributes: SchemaAttribute[];
  attributes_total: number;
  sizes: { label: string; items: number }[];
  largest: { name: string; key: string; size: number }[];
  findings: PageFinding[];
  passing: string[];
  call: string;
}

/** A read of many items: how many there are, how often each value of an attribute occurs, or the largest ones. */
export type ReadKind = "count" | "values" | "largest";

export interface ReadAsked {
  kind: ReadKind;
  table: string;
  index?: string;
  /** The Items tab's filters as JSON. */
  where?: string;
  attribute?: string;
  /** The most items to read; every one without it. */
  limit?: number | undefined;
}

/** What such a read found, whole or up to where it was stopped. */
export interface ReadFound {
  kind: ReadKind;
  scanned: number;
  read_units: number;
  cost: number | null;
  is_whole: boolean;
  is_stopped: boolean;
  matched: number;
  missing: number;
  distinct: number;
  values: { text: string; items: number; size: number }[];
  largest: { name: string; key: string; size: number }[];
}

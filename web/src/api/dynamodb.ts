/**
 * What a DynamoDB table's page reads: the table (GET /api/dynamodb/tables/<table>, server/ddb_pages.py), a page of its
 * items (GET /api/dynamodb/items/<table>) and one item whole (GET /api/dynamodb/item/<table>, server/ddb_items.py).
 */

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
}

export interface ItemField {
  name: string;
  type: string;
  role: string;
  value: unknown;
}

export interface OneItem {
  size: number;
  fields: ItemField[];
  /** The other items that share a key value with this one, on the table ('') or an index. */
  paths: { index: string; attribute: string; value: string }[];
  json: string;
  call: string;
}

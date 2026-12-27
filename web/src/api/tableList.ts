/** What GET /api/dynamodb/tables answers: the region's tables, read in two steps (server/ddb_list.py). */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";

/** The steps the list is read in, in order: the tables with their settings, then their last day in CloudWatch. */
export type TableListStep = "list" | "numbers";

/** One table's line in the list, as far as the steps have read it. */
export interface ListedTable {
  name: string;
  partition_key: string;
  sort_key: string;
  indexes: string[];
  /** DynamoDB's own estimates, refreshed about every 6 hours. */
  items: number | null;
  size_bytes: number | null;
  on_demand: boolean;
  /** The provisioned capacity in words, '' on demand. */
  capacity: string;
  /** Point-in-time recovery; null when it couldn't be read. */
  has_backups: boolean | null;
  /** Its pill: a word or two, its tone ('bad', 'warn', 'ok', 'idle' or '') and why. */
  status: string;
  tone: string;
  why: string;
  /** The lead of the warning it says first, '' with none. */
  headline: string;
  findings: PageFinding[];
  /** The list's hours in capacity units; null until they're read, or when CloudWatch couldn't be. */
  read_units: number | null;
  write_units: number | null;
  /** Units read and written an hour, oldest first. */
  trend: number[];
  throttled: number | null;
  /** How much of its provisioned capacity the busiest period used, 1 being all of it; null on demand. */
  capacity_used: number | null;
  monthly_cost: number;
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
}

/** A note above the list, its words as parts. */
export interface TableListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The tables in a region as far as `steps` have read them. */
export interface TableListing {
  region: string;
  steps: TableListStep[];
  days: number;
  until: string | null;
  tables: ListedTable[];
  notes: TableListNote[];
  metrics_read: number;
  read_at: string;
  from_memory: boolean;
}

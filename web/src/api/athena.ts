/**
 * What Athena and the Glue Data Catalog's pages read: the region for every tab (GET /api/athena/overview,
 * server/athena_pages.py), a past query whole, a table's page and what a new query would cost (server/athena_details.py).
 * Times are ISO UTC, sizes bytes, costs dollars.
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

/** A page's or a tab's first sentence, what's behind it, its tone, and the tab that shows more ('' for none). */
export interface AthenaVerdict {
  headline: string;
  detail: string;
  tone: string;
  tab: string;
}

/** A past query on one line; `kind` is its place in the page's kinds, `failure` Athena's code when it didn't finish. */
export interface ListedQuery {
  id: string;
  sql: string;
  state: string;
  workgroup: string;
  database: string;
  submitted: string | null;
  seconds: number | null;
  scanned: number;
  cost: number;
  tables: string[];
  reused: boolean;
  kind: number | null;
  failure: string;
  error: string;
}

/** The same SQL but for its values: what its runs cost, and what would make it cheaper. */
export interface QueryKind {
  sql: string;
  runs: number;
  failed: number;
  scanned: number;
  cost: number;
  share: number;
  last: string | null;
  last_id: string;
  workgroups: string[];
  tables: string[];
  steps: string[];
  schedule: string;
}

/** Why some queries didn't finish, and their IDs, newest first. */
export interface FailureCause {
  kind: string;
  title: string;
  meaning: string;
  fix: string;
  count: number;
  message: string;
  workgroups: string[];
  queries: string[];
}

export interface ListedTable {
  name: string;
  database: string;
  is_view: boolean;
  format: string;
  keys: string[];
  projected: boolean;
  location: string;
  updated: string | null;
  status: string;
  tone: string;
  queries: number;
  cost: number;
  columns: number;
  findings: PageFinding[];
}

export interface ListedCrawler {
  name: string;
  status: string;
  tone: string;
  database: string;
  /** Its schedule in words: 'daily', 'on demand'. */
  runs: string;
  schedule: string;
  last: string | null;
  seconds: number | null;
  created: number | null;
  updated: number | null;
  deleted: number | null;
  targets: string[];
  error: string;
  findings: PageFinding[];
}

export interface ListedWorkgroup {
  name: string;
  state: string;
  engine: string;
  output: string;
  /** The most one query may scan; null for no limit. */
  limit: number | null;
  queries: number;
  failed: number;
  scanned: number;
  cost: number;
  largest: number;
  error: string;
  findings: PageFinding[];
}

/** One day: its queries and cost, `by_kind` the part of the first few kinds of query. */
export interface AthenaDay {
  day: string;
  queries: number;
  failed: number;
  cost: number;
  by_kind: number[];
}

/** The strip's numbers; null for what couldn't be read. */
export interface AthenaTotals {
  queries: number | null;
  failed: number | null;
  scanned: number | null;
  cost: number | null;
  monthly: number | null;
  tables: number | null;
  broken_tables: number;
  databases: number | null;
  crawlers: number | null;
  stuck_crawlers: number;
}

/** The region, read once for every tab. */
export interface AthenaPage {
  region: string;
  days: number;
  read_at: string;
  verdict: AthenaVerdict;
  verdicts: Record<string, AthenaVerdict>;
  /** What Nim can say when asked, per tab. */
  answers: Record<string, NimAnswer[]>;
  passing: string[];
  totals: AthenaTotals;
  daily: AthenaDay[];
  findings: PageFinding[];
  queries: ListedQuery[];
  kinds: QueryKind[];
  causes: FailureCause[];
  tables: ListedTable[];
  crawlers: ListedCrawler[];
  workgroups: ListedWorkgroup[];
  notes: string[];
  prices: string;
}

/** The first rows a query saved, as text. */
export interface SavedRows {
  columns: string[];
  types: string[];
  rows: (string | null)[][];
  truncated: boolean;
}

/** A past query whole. */
export interface QueryPage {
  query: ListedQuery;
  sql: string;
  error: string;
  queued_seconds: number;
  engine: string;
  output: string;
  rows_in: number | null;
  rows_out: number | null;
  results: SavedRows | null;
  findings: PageFinding[];
  boto3: string;
  pandas: string;
  notes: string[];
}

export interface TableColumn {
  name: string;
  type: string;
  comment: string;
}

export interface TableFacts {
  name: string;
  database: string;
  format: string;
  is_view: boolean;
  columns: TableColumn[];
  keys: TableColumn[];
  partitions: number | null;
  partitions_complete: boolean;
  projected: boolean;
  newest_partitions: string[][];
  location: string;
  state: string;
  size: number;
  files: number;
  complete: boolean;
  newest_file: string | null;
  created: string | null;
  updated: string | null;
  view_sql: string;
}

/** A catalog table's page. */
export interface GlueTablePage {
  region: string;
  days: number;
  read_at: string;
  verdict: AthenaVerdict;
  passing: string[];
  table: TableFacts;
  findings: PageFinding[];
  queries: ListedQuery[];
  query_count: number;
  failed: number;
  scanned: number;
  cost: number;
  full_scan_cost: number;
  snippets: { title: string; sql: string }[];
  notes: string[];
  prices: string;
}

/** A table a new query names. */
export interface PlannedTable {
  name: string;
  format: string;
  size: number | null;
  complete: boolean;
  keys: string[];
  is_filtered: boolean;
}

/** What a new query would read and cost at most, and the Python that runs it. */
export interface PlanPage {
  verdict: AthenaVerdict;
  tables: PlannedTable[];
  most_scanned: number | null;
  most_cost: number | null;
  findings: PageFinding[];
  boto3: string;
  pandas: string;
  notes: string[];
}

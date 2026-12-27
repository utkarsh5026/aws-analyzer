/**
 * What the server answers about a Bedrock knowledge base's page (server/kb_pages.py): its files, one file and a
 * question asked of one. Times are ISO UTC. Text from the knowledge base is drawn as text, never as HTML.
 */

import type { ChunksBlock, IndexStep } from "../blocks/bedrockTypes";
import type { Tone } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

/** The knowledge base a page is about. */
export interface KbSummary {
  id: string;
  name: string;
  region: string;
  status: string;
}

/** One file of a knowledge base next to Bedrock's record of it. */
export interface KbFile {
  uri: string;
  name: string;
  key: string;
  folder: string;
  data_source_id: string;
  data_source: string;
  /** failed, changed, new, skipped, deleted, partial, ignored, indexing, unchecked or indexed. */
  state: string;
  state_label: string;
  tone: Tone;
  note: string;
  status: string;
  reason: string;
  size: number | null;
  modified: string | null;
  indexed: string | null;
  storage_class: string;
  has_metadata: boolean;
  searchable: boolean;
  type: string;
}

export interface StateCount {
  state: string;
  label: string;
  tone: Tone;
  count: number;
}

/** A data source's files next to its index, and what its next sync has to do. */
export interface SyncPlan {
  total: number;
  /** Indexed as they are in the source. */
  current: number;
  new: number;
  changed: number;
  deleted: number;
  /** Files Bedrock couldn't index, which it tries again. */
  failed: number;
  unread: number;
  /** New, changed, deleted and failed together. */
  expected: number;
  /** The files couldn't all be read, so there may be more. */
  is_partial: boolean;
}

/** A data source as the page offers to sync it. */
export interface SyncStep {
  data_source_id: string;
  data_source: string;
  /** The AWS CLI command that does the same. */
  command: string;
  /** Whether a sync would change what searches find. */
  needs_sync: boolean;
  /** null when Bedrock keeps no file list for it (a web crawler, ...). */
  plan: SyncPlan | null;
  /** The ID of the sync that's running, '' for none. */
  running: string;
  last_synced: string | null;
}

export interface FilesPage {
  kb: KbSummary;
  /** The one sentence that opens the tab, and its tone. */
  verdict: KbVerdict;
  /** Problems first. */
  files: KbFile[];
  counts: StateCount[];
  findings: PageFinding[];
  syncs: SyncStep[];
  sources: Record<string, string>;
  kinds: Record<string, string>;
  last_sync: Record<string, string | null>;
  /** Data source ID -> what stopped at the limit ('documents', 'files'). */
  truncated: Record<string, string[]>;
  errors: Record<string, Record<string, string>>;
  limit: number | null;
  read_at: string;
  seconds: number;
  from_memory: boolean;
}

/** A file's chunks, as file()'s report sends them (the chunks block, without its kind). */
export type KbChunks = Omit<ChunksBlock, "kind">;

export interface ChunkSummary {
  count: number;
  truncated: boolean;
  median_tokens: number;
  pages: number[];
  tiny: number;
  repeats: number;
  coverage: number | null;
  outside: number;
  text_note: string;
  query: string;
  asked: number;
  seconds: number;
}

export interface KbMetadata {
  uri: string;
  found: boolean;
  attributes: Record<string, unknown>;
  types: Record<string, string>;
  embedded: string[];
  problems: string[];
  error: string;
  text: string;
  size: number | null;
  modified: string | null;
}

export interface FilePage {
  kb: KbSummary;
  file: KbFile;
  steps: IndexStep[];
  chunks: KbChunks | null;
  chunk_summary: ChunkSummary | null;
  metadata: KbMetadata | null;
  findings: PageFinding[];
  notes: string[];
  can_ask: boolean;
}

export interface KbPassage {
  rank: number;
  score: number | null;
  uri: string;
  name: string;
  is_this_file: boolean;
  page: number | null;
  text: string;
}

export interface ProbePage {
  uri: string;
  question: string;
  inside: KbPassage[];
  across: KbPassage[];
  rank: number | null;
  findings: PageFinding[];
  seconds: number;
}

const BASE = "api/bedrock_kb/kbs";

function kbBase(kb: string): string {
  return `${BASE}/${encodeURIComponent(kb)}`;
}

/** The address of a knowledge base's files. */
export function filesAddress(kb: string): string {
  return `${kbBase(kb)}/files`;
}

/** The address of one of its files. */
export function fileAddress(kb: string, uri: string): string {
  return `${kbBase(kb)}/file?${new URLSearchParams({ uri })}`;
}

/** The address of a question asked of one of its files. */
export function probeAddress(kb: string, uri: string, question: string): string {
  return `${kbBase(kb)}/probe?${new URLSearchParams({ uri, question })}`;
}

/** The Overview's first sentence, the numbers behind it, and its tone. */
export interface KbVerdict {
  headline: string;
  detail: string;
  tone: Tone;
}

/** A knowledge base's listed files added up by what they mean for searches. */
export interface FileTally {
  total: number;
  /** Indexed as they are in S3. */
  current: number;
  failed: number;
  /** Changed, added or deleted since the last sync. */
  waiting: number;
  /** Skipped or ignored: a type Bedrock doesn't read. */
  unread: number;
}

/** One file as the Overview's square. */
export interface FileSquare {
  name: string;
  uri: string;
  data_source: string;
  state: string;
  label: string;
  tone: Tone;
}

/** One sync of a data source. */
export interface KbSync {
  data_source: string;
  started: string | null;
  updated: string | null;
  /** COMPLETE, FAILED, IN_PROGRESS, ... */
  status: string;
  scanned: number;
  new: number;
  modified: number;
  deleted: number;
  failed: number;
  reasons: string[];
}

/** A data source as "how it's built" shows it. */
export interface KbSource {
  id: string;
  name: string;
  kind: string;
  location: string;
  chunking: string;
  parsing: string;
  keeps_chunks: boolean;
  last_status: string;
  last_started: string | null;
  waiting: number;
}

/** What the knowledge base is. */
export interface KbSetup {
  kind: string;
  vector_store: string;
  store_detail: string;
  embedding_model: string;
  embedding_dims: number | null;
}

/** One part of what it costs: USD a month, or null when it's paid per use or by another service. */
export interface KbCostPart {
  label: string;
  monthly: number | null;
  how: string;
  /** Paid per file indexed or per question, not a month. */
  per_use: boolean;
}

/** A knowledge base's Overview (server/kb_overview.py). */
export interface KbOverview {
  kb: KbSummary;
  setup: KbSetup;
  verdict: KbVerdict;
  tally: FileTally;
  counts: StateCount[];
  /** Problems first; every file when `all_squares`, else only those that need something. */
  squares: FileSquare[];
  all_squares: boolean;
  /** Data sources Bedrock keeps no file list for (a web crawler, ...). */
  unlisted: string[];
  last_sync: KbSync | null;
  newest_sync: KbSync | null;
  /** The last `sync_days`, oldest first. */
  syncs: KbSync[];
  sync_days: number;
  sources: KbSource[];
  cost: KbCostPart[];
  monthly: number | null;
  findings: PageFinding[];
  passing: string[];
  sync_steps: SyncStep[];
  errors: Record<string, string>;
  read_at: string;
  from_memory: boolean;
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}

/** A sync as the Syncs tab lists it. */
export interface ListedSync extends KbSync {
  id: string;
  /** 'Done', '2 files left out', 'Failed', 'Running', ... */
  outcome: string;
  tone: Tone;
  seconds: number | null;
}

/** A sync as it stands (server/kb_sync_start.py). */
export interface SyncLook {
  sync: ListedSync;
  data_source_id: string;
  is_running: boolean;
  verdict: KbVerdict;
  /** Files added, updated, removed or failed on so far. */
  handled: number;
  /** The files that were waiting when it started, null when that isn't known. */
  expected: number | null;
}

/** Where a sync is started (POST), and how one stands is asked. */
export function syncAddress(kb: string): string {
  return `${kbBase(kb)}/sync`;
}

/** The address of whether a sync of a data source would be allowed all the way. */
export function syncAccessAddress(kb: string, dataSourceId: string): string {
  return `${syncAddress(kb)}/access?${new URLSearchParams({ data_source: dataSourceId })}`;
}

/** The address of how one sync stands. */
export function syncLookAddress(kb: string, dataSourceId: string, id: string): string {
  return `${syncAddress(kb)}?${new URLSearchParams({ data_source: dataSourceId, id })}`;
}

/** A knowledge base's Syncs tab (server/kb_syncs.py). */
export interface KbSyncsPage {
  kb: KbSummary;
  verdict: KbVerdict;
  /** The syncs of the `sync_days` read added up. */
  totals: { ran: number; failed: number; changed: number; typical_seconds: number | null };
  /** Those syncs, newest first, at most `most`. */
  history: ListedSync[];
  /** The same, oldest first. */
  syncs: ListedSync[];
  /** The newest one there is, whatever the days read. */
  newest_sync: ListedSync | null;
  sync_days: number;
  until: string | null;
  most: number;
  sources: KbSource[];
  waiting: number;
  findings: PageFinding[];
  sync_steps: SyncStep[];
  read_at: string;
}

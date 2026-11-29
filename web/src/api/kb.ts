/**
 * What the server answers about a Bedrock knowledge base's page (server/kb_pages.py): its files, one file and a
 * question asked of one. Times are ISO UTC. Text from the knowledge base is drawn as text, never as HTML.
 */

import type { ChunksBlock, IndexStep } from "../blocks/bedrockTypes";
import type { Tone } from "../blocks/types";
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

/** A data source that needs a sync, and the AWS CLI command that syncs it (copied, never run). */
export interface SyncStep {
  data_source_id: string;
  data_source: string;
  command: string;
}

export interface FilesPage {
  kb: KbSummary;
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

const BASE = "/api/bedrock_kb/kbs";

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

/** What GET /api/bedrock_kb/kbs answers: the region's knowledge bases, read in two steps (server/kb_list.py). */

import type { Part } from "../blocks/types";

/** The steps the list is read in, in order: the names, then each one's settings, data sources and latest syncs. */
export type KbListStep = "list" | "details";

/** One data source of a knowledge base: S3, WEB, CONFLUENCE, ... and where it reads from. */
export interface ListedSource {
  id: string;
  name: string;
  kind: string;
  location: string;
}

/** One knowledge base's line in the list, as far as the steps have read it. */
export interface ListedKb {
  id: string;
  name: string;
  /** What opens its page: its name, or its ID when it shares it. */
  ref: string;
  description: string;
  /** Whether its settings and syncs were read yet; before that only its name, status and description are known. */
  is_described: boolean;
  kind: string;
  vector_store: string;
  embedding_model: string;
  sources: ListedSource[];
  /** Its pill: a word or two, its tone ('bad', 'warn', 'ok', 'idle', '' before it's described) and why. */
  status: string;
  tone: string;
  why: string;
  headline: string;
  warnings: number;
  /** What each data source's last finished sync read and couldn't index; null when none ever finished. */
  documents: number | null;
  failed: number | null;
  /** When its newest sync started, whatever its outcome. */
  last_sync: string | null;
  last_sync_status: string;
  /** The vector store's idle cost; null when another service bills it. */
  monthly_cost: number | null;
  cost_note: string;
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
  /** Why it couldn't be described, in words; '' when it was. */
  describe_error: string;
}

/** A note above the list, its words as parts. */
export interface KbListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The knowledge bases in a region as far as `steps` have read them. */
export interface KbListing {
  region: string;
  steps: KbListStep[];
  kbs: ListedKb[];
  notes: KbListNote[];
  read_at: string;
  from_memory: boolean;
}

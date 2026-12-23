/**
 * What the server answers for a knowledge base's Search tab (server/kb_search.py): a question's passages, the same
 * question under several settings, and test questions checked. Text from the knowledge base is drawn as text.
 */

import type { Hit } from "../blocks/bedrockTypes";
import type { PageFinding } from "./errors";
import type { KbVerdict } from "./kb";

export interface FoundPassage {
  rank: number;
  score: number | null;
  /** Its score against the best one's, 0 to 1. */
  share: number | null;
  uri: string;
  name: string;
  page: number | null;
  metadata: Record<string, unknown>;
  /** Its text, the question's words marked. */
  parts: Hit[];
}

/** A file passages came from, and the rank of its best one. */
export interface FoundFile {
  uri: string;
  name: string;
  passages: number;
  best: number;
}

export interface KbSearchPage {
  question: string;
  verdict: KbVerdict;
  passages: FoundPassage[];
  files: FoundFile[];
  asked: number;
  searched: string;
  /** The model that ordered them again, '' when none did. */
  reranked: string;
  findings: PageFinding[];
  seconds: number;
  cost: number;
}

/** One setting of a comparison. */
export interface ComparedSetting {
  search: string;
  /** SEMANTIC or HYBRID. */
  search_type: string;
  n: number;
  found: number;
  files: number;
  only_here: number;
  seconds: number;
  /** Why it couldn't run, '' when it did. */
  error: string;
}

export interface ComparedPassage {
  uri: string;
  name: string;
  page: number | null;
  parts: Hit[];
  /** Its rank under each setting that ran, in their order; null: not found. */
  ranks: (number | null)[];
}

export interface KbComparePage {
  question: string;
  verdict: KbVerdict;
  /** Those that ran first. */
  settings: ComparedSetting[];
  passages: ComparedPassage[];
  cost: number;
}

/** A test question, and where the file that should answer it came up. */
export interface CheckedCase {
  question: string;
  expected: string;
  rank: number | null;
  first: string[];
}

export interface KbCheckPage {
  verdict: KbVerdict;
  /** The missed ones first. */
  cases: CheckedCase[];
  asked: number;
  searched: string;
  hit_rate: number;
  mrr: number;
  findings: PageFinding[];
  seconds: number;
  cost: number;
}

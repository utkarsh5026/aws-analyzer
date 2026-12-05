/**
 * The Bedrock blocks as the server sends them (bedrock_kb/blocks.py, bedrock_chat/blocks.py, _bedrock/blocks.py and
 * _bedrock/markdown.py's tree): a passage, a link, how a file was indexed, a file's chunks, an answer as a markdown
 * tree, code as coloured tokens, JSON, a question with what came back, and a test run's questions. Every text is AWS
 * data, a model's or the tool's: the components draw it as text.
 */

import type { Finding, Part, Tone } from "./types";

/** A piece of text with the question's words marked. */
export interface Hit {
  text: string;
  hit: boolean;
}

/** An answer's markdown, as _bedrock/markdown.py's _MarkdownTree reads it. */
export type InlineNode =
  | { t: "text"; text: string; cited: boolean }
  | { t: "mark"; text: string }
  | { t: "br" }
  | { t: "code" | "em" | "strong" | "strongem" | "del"; children: InlineNode[] }
  | { t: "a"; href: string; children: InlineNode[] };

export type MarkdownNode =
  | { t: "p"; children: InlineNode[] }
  | { t: "h"; level: number; children: InlineNode[] }
  | { t: "hr" }
  | {
      t: "code";
      lang: string;
      text: string;
      children: InlineNode[];
      /** [piece, colour class] for Python, JSON and shell, when nothing in the block is cited. */
      tokens?: [string, string][];
    }
  | { t: "quote"; children: MarkdownNode[] }
  | { t: "list"; ordered: boolean; start: number; loose: boolean; items: MarkdownNode[][] }
  | { t: "table"; aligns: string[]; header: InlineNode[][]; rows: InlineNode[][][] };

export interface AnswerBlock {
  kind: "answer";
  text: string;
  blocks: MarkdownNode[];
}

export interface PassageBlock {
  kind: "passage";
  rank: number;
  score: number | null;
  /** Its score against the best one's, 0 to 1. */
  score_share: number | null;
  source: string;
  detail: string;
  meta: string;
  /** '' when it doesn't open over http(s). */
  url: string;
  parts: Hit[];
}

export interface LinkBlock {
  kind: "link";
  url: string;
  text: string;
}

export interface IndexStep {
  step: string;
  says: string;
  detail: string;
  tone: Tone;
}

export interface StepsBlock {
  kind: "steps";
  title: string;
  items: IndexStep[];
}

export interface Chunk {
  number: number;
  page: number | null;
  tokens: number;
  words: number;
  tiny: boolean;
  /** Characters it repeats from the chunk before. */
  overlap: number;
  snippet: string;
  score: number | null;
  meta: string;
  repeated: Hit[];
  rest: Hit[];
}

export interface ChunksBlock {
  kind: "chunks";
  title: string;
  chunks: Chunk[];
  /** Where each chunk sits in the file's text, 0 to 1, when it was read. */
  spans: [number, number][];
  coverage: number | null;
}

export interface CodeBlock {
  kind: "code";
  title: string;
  lang: string;
  text: string;
  /** [piece, colour class]: jk, js, jn, jl, pk, pf, pa, pc, or '' for plain. */
  tokens: [string, string][];
}

export interface JsonBlock {
  kind: "json";
  title: string;
  value: unknown;
  open_depth: number;
  collapsed: boolean;
  marks: { path: (string | number)[]; why: string }[];
  notes: { path: (string | number)[]; note: string }[];
}

export interface MetadataLine {
  key: string;
  value: string;
  bedrock: boolean;
}

export interface Source {
  number: number;
  name: string;
  page: number | null;
  uri: string;
  score: number | null;
  score_share: number | null;
  /** The [n] the answer to the same question cites it as (a search's passages). */
  cited_as: number | null;
  parts: Hit[];
  snippet: Hit[];
  metadata: MetadataLine[];
  no_own_metadata: string;
}

/** A question and what came back: an answer (null for a search), the findings and the passages. */
export interface Exchange {
  question: string;
  retrieve_only: boolean;
  model: string;
  numbers: string;
  answer: MarkdownNode[] | null;
  findings: Finding[];
  sources: Source[];
  request: unknown;
  response: unknown;
}

export interface ExchangeBlock extends Exchange {
  kind: "exchange";
}

/** The passages under an answer (the ones it cites) or a search (every one found, best first), on their own. */
export interface SourcesBlock {
  kind: "sources";
  retrieve_only: boolean;
  sources: Source[];
}

export interface ResultRow {
  number: number;
  question: string;
  verdict: string;
  tone: Tone;
  stats: string;
  change: string;
  better: boolean;
  expected: string;
  /** Why it wasn't answered, as parts; empty when it was. */
  unanswered: Part[];
  failed: boolean;
  exchange: Exchange | null;
}

export interface ResultsBlock {
  kind: "results";
  rows: ResultRow[];
}

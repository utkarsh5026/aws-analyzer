/**
 * The Query writer's endpoints (server/ddb_writer.py): what a table's tab opens with, a request asked as a job (its
 * steps streamed as 'step' events, then a 'turn'), a new conversation, and what one of its reads finds.
 */

import type { MarkdownNode } from "../blocks/bedrockTypes";
import type { AgentCall, AgentModel } from "./agent";
import { api } from "./client";
import type { IndexIdea, Snippet } from "./dynamodb";
import type { JobSummary } from "./types";

/** One read of a query: what it's for, what it asks in plain words, what trying it took, and its code. */
export interface QueryStep {
  read: number;
  why: string;
  operation: string;
  table: string;
  index: string;
  by: string;
  filter: string;
  attributes: string;
  limit: number;
  descending: boolean;
  found: number;
  examined: number;
  read_units: number;
  /** Whether only its start was tried, so the whole read takes more. */
  is_partial: boolean;
  /** What reading every item of a Scan takes, null when it can't be told or isn't one. */
  whole_units: number | null;
  cost: number | null;
  notes: string[];
  snippets: Snippet[];
}

/** Something wrong with the query that was pasted: what, why DynamoDB behaves so, and what the new one does. */
export interface QueryProblem {
  what: string;
  why: string;
  fix: string;
}

/** A finished query. */
export interface QueryDraft {
  title: string;
  summary: string;
  steps: QueryStep[];
  /** A Python program that puts the reads together, '' when one read is enough. */
  program: string;
  problems: QueryProblem[];
  changes: string[];
  cautions: string[];
  index: IndexIdea | null;
}

/** A request and what came of it; `draft` is null when it was only explained. */
export interface WriterTurn {
  number: number;
  words: string;
  code: string;
  error: string;
  answer: MarkdownNode[];
  calls: AgentCall[];
  draft: QueryDraft | null;
  seconds: number;
  cost: number | null;
  problem: string;
  stopped: string;
}

export interface WriterSetup {
  model: AgentModel;
  turns: WriterTurn[];
  busy: JobSummary | null;
}

/** What's asked: words, and a query to check with the error it gave. `shares_values` lets the model see values. */
export interface WriterRequest {
  words: string;
  code: string;
  error: string;
  shares_values: boolean;
}

function writerAddress(table: string): string {
  return `api/dynamodb/writer/${encodeURIComponent(table)}`;
}

export function readWriter(table: string): Promise<WriterSetup> {
  return api<WriterSetup>(writerAddress(table));
}

export function askWriter(table: string, request: WriterRequest): Promise<{ job: JobSummary }> {
  return api<{ job: JobSummary }>(writerAddress(table), request);
}

export function restartWriter(table: string): Promise<Pick<WriterSetup, "turns" | "busy">> {
  return api<Pick<WriterSetup, "turns" | "busy">>(`${writerAddress(table)}/new`, {});
}

/** Where what one read finds is, `start` being the page before's `next`. */
export function writerRowsAddress(table: string, read: number, start = ""): string {
  const asked = new URLSearchParams({ read: String(read), ...(start ? { start } : {}) });
  return `${writerAddress(table)}/rows?${asked}`;
}

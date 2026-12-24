/**
 * Bedrock chat's endpoints (server/kb_chat.py): the knowledge bases and models to pick from, a question asked as a
 * job (its answer streamed as 'text' events, then a 'turn'), and a conversation's turns so far.
 */

import type { MarkdownNode } from "../blocks/bedrockTypes";
import { api, apiDelete } from "./client";
import type { JobSummary, ReportBlocks } from "./types";

export interface KbChoice {
  id: string;
  name: string;
  status: string;
  description: string;
}

export interface ModelChoice {
  /** What to ask with: the model's ID, or the inference profile that serves it. */
  id: string;
  /** The foundation model's own ID, which the default names. */
  foundation: string;
  name: string;
  provider: string;
  via: string;
}

/** What the Chat page offers: the region's knowledge bases and text models, and what couldn't be listed. */
export interface ChatChoices {
  region: string;
  kbs: KbChoice[];
  models: ModelChoice[];
  default_model: string;
  problems: string[];
}

/** A file of a knowledge base that a question can be asked of alone. */
export interface FileChoice {
  uri: string;
  name: string;
  /** Where it is in its bucket: 'policies/', '' at its top. */
  folder: string;
  /** Its data source's name, '' when the files all come from one. */
  source: string;
  /** Whether only part of it is indexed. */
  is_partial: boolean;
}

/** A knowledge base's indexed files, and what the list leaves out ('' for nothing). */
export interface FileChoices {
  kb: string;
  files: FileChoice[];
  note: string;
}

/** A setting a question can be sent with (the analyzer's request_schema()), as the Settings panel offers it. */
export interface SettingField {
  key: string;
  label: string;
  doc: string;
  group: string;
  kind: "integer" | "float" | "boolean" | "choice" | "text" | "long_text" | "list" | "json";
  choices: string[];
  low: number | null;
  high: number | null;
  where: string;
  default: unknown;
  common: boolean;
  placeholder: string;
  container: string;
}

/** Every setting, and the ones a new conversation starts with. */
export interface ChatSettings {
  fields: SettingField[];
  boto: string;
  starting: Record<string, unknown>;
}

/** One question and its answer, as the page draws it. */
export interface ChatTurn {
  number: number;
  question: string;
  retrieve_only: boolean;
  kb: { id: string; name: string };
  model: string;
  /** The answer's grounded share, 0 to 1; null for a search. */
  grounded: number | null;
  cited: number;
  sources: number;
  cost: string;
  seconds: number;
  streamed: boolean;
  text: string;
  /** The answer's markdown with [n] after each span that cites source n. */
  marked: string;
  settings: Record<string, unknown>;
  /** The s3:// paths of the only files it looked in; none for all of them. */
  files: string[];
  report: ReportBlocks;
}

/** The question a conversation is still answering, and the job that streams its answer. */
export interface AskedNow {
  job: string;
  question: string;
  retrieve_only: boolean;
}

export interface ChatTurns {
  chat: string;
  kb: string;
  model: string;
  turns: ChatTurn[];
  /** Null when nothing is being answered. */
  asking: AskedNow | null;
}

export interface Asked {
  chat: string;
  job: JobSummary;
}

/** The answer so far, while it's written: its text, and its markdown laid out. */
export interface WrittenSoFar {
  text: string;
  blocks: MarkdownNode[];
}

/** What a question goes with: the conversation it follows up on, the knowledge base, the model, and its kind. */
export interface AskOptions {
  chat: string;
  kb: string;
  model: string;
  retrieveOnly: boolean;
  settings: Record<string, string | boolean>;
  /** The only files to look in, by s3:// path; none for all of them. */
  files: string[];
}

const BASE = "api/bedrock_chat";

/** The knowledge bases and models to pick from (refresh reads them again). */
export function readChoices(refresh = false): Promise<ChatChoices> {
  return api<ChatChoices>(`${BASE}/choices${refresh ? "?refresh=true" : ""}`);
}

/** The files of a knowledge base to pick from (refresh lists them again). */
export function readFiles(kb: string, refresh = false): Promise<FileChoices> {
  return api<FileChoices>(`${BASE}/files?kb=${encodeURIComponent(kb)}${refresh ? "&refresh=true" : ""}`);
}

/** Every setting a question can be sent with. */
export function readSettings(): Promise<ChatSettings> {
  return api<ChatSettings>(`${BASE}/settings`);
}

/** Starts a question; its job's events stream the answer. */
export function askQuestion(question: string, options: AskOptions): Promise<Asked> {
  return api<Asked>(`${BASE}/ask`, {
    question,
    chat: options.chat,
    kb: options.kb,
    model: options.model,
    retrieve_only: options.retrieveOnly,
    settings: options.settings,
    files: options.files,
  });
}

/** A conversation's turns so far; throws when it's gone. */
export function readChat(chat: string): Promise<ChatTurns> {
  return api<ChatTurns>(`${BASE}/chats/${encodeURIComponent(chat)}`);
}

/** Stops a question while it's answering. */
export function stopQuestion(job: string): Promise<JobSummary> {
  return apiDelete<JobSummary>(`api/jobs/${encodeURIComponent(job)}`);
}

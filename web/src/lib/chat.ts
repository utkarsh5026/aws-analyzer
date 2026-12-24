/**
 * The Chat page's pure side: what it keeps in the browser between visits (the conversation, knowledge base and
 * model, and the earlier conversations the server still holds), which knowledge base and model it starts on, what a
 * turn is made of (its answer, its sources, anything else worth saying), and the facts under each answer.
 */

import type { ChatTurn, KbChoice, ModelChoice } from "../api/chat";
import type { ReportBlocks } from "../api/types";
import type { AnswerBlock, Source, SourcesBlock } from "../blocks/bedrockTypes";
import type { FindingsBlock } from "../blocks/types";
import { fileName } from "./choices";
import type { PreviewKind } from "./preview";

/** What the page keeps between visits: the conversation's ID ('' for none yet), its knowledge base and model. */
export interface ChatPlace {
  chat: string;
  kb: string;
  model: string;
  /** The only files of the knowledge base to look in, by s3:// path; none for all of them. */
  files: string[];
}

export const NO_PLACE: ChatPlace = { chat: "", kb: "", model: "", files: [] };
const PERCENT = 100;
const ACTIVE = "ACTIVE";

function textField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((each) => typeof each === "string") : [];
}

/** A kept place read back: anything that isn't one is no place. */
export function placeFromText(text: string | null): ChatPlace {
  if (!text) return NO_PLACE;
  try {
    const read = JSON.parse(text) as Record<string, unknown>;
    return {
      chat: textField(read.chat),
      kb: textField(read.kb),
      model: textField(read.model),
      files: textList(read.files),
    };
  } catch {
    return NO_PLACE;
  }
}

/** The ID of the knowledge base a page names, by its ID or its name; '' when the region has none called that. */
export function kbNamed(kbs: KbChoice[], asked: string): string {
  return kbs.find((kb) => kb.id === asked || kb.name === asked)?.id ?? "";
}

/** The knowledge base to start on: the one kept when it's still there, else the first active one, else the first. */
export function startingKb(kbs: KbChoice[], kept: string, asked = ""): string {
  const named = kbNamed(kbs, asked);
  if (named) return named;
  if (kbs.some((kb) => kb.id === kept)) return kept;
  return (kbs.find((kb) => kb.status === ACTIVE) ?? kbs[0])?.id ?? "";
}

/**
 * The model to start on: the one kept when it's still offered, else the default (named by its own ID or the profile
 * that serves it), else the first.
 */
export function startingModel(models: ModelChoice[], kept: string, fallback: string): string {
  if (kept && models.some((model) => model.id === kept)) return kept;
  const byDefault = models.find((model) => model.id === fallback || model.foundation === fallback);
  return byDefault?.id ?? models[0]?.id ?? fallback;
}

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

/** The files a question is kept to, in a few words: 'All files', 'refund-policy.pdf', '3 files'. */
export function filesText(uris: string[]): string {
  const [first] = uris;
  if (first === undefined) return "All files";
  return uris.length === 1 ? fileName(first) : count(uris.length, "file");
}

/** The facts under an answer: its model, the files it was kept to, how grounded it is, its sources, cost and time. */
export function turnFacts(turn: ChatTurn): string[] {
  const seconds = `${turn.seconds.toFixed(1)}s`;
  const only = turn.files.length ? `only ${filesText(turn.files)}` : "";
  if (turn.retrieve_only) {
    return [turn.kb.name, "search only", only, count(turn.sources, "passage"), seconds].filter(Boolean);
  }
  const grounded = turn.grounded === null ? "" : `${Math.round(turn.grounded * PERCENT)}% grounded`;
  const facts = [turn.model, only, grounded, `${count(turn.cited, "source")} cited`, `≈ ${turn.cost}`, seconds];
  return facts.filter(Boolean);
}

/** Whether a key press in the question box sends it: Enter, not Shift+Enter and not while composing a character. */
export function isSendKey(event: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

/** A conversation to go back to: its ID, first question, knowledge base, model, questions asked and when last. */
export interface KeptChat {
  id: string;
  title: string;
  kb: string;
  kbName: string;
  model: string;
  questions: number;
  /** When it was last asked, in ISO 8601. */
  at: string;
}

/** The server forgets a conversation this long after its last question (server/kb_chat.py's CHAT_HOURS). */
export const CHAT_HOURS = 6;
const CHATS_KEPT = 12;
const HOUR_MS = 3_600_000;

function isKeptChat(value: unknown): value is KeptChat {
  if (typeof value !== "object" || value === null) return false;
  const read = value as Record<string, unknown>;
  const hasWords = ["id", "title", "kb", "kbName", "model", "at"].every((key) => typeof read[key] === "string");
  return hasWords && typeof read.questions === "number";
}

/** The kept conversations read back, newest first, without the ones the server has forgotten by `now`. */
export function chatsFromText(text: string | null, now: number): KeptChat[] {
  if (!text) return [];
  try {
    const read: unknown = JSON.parse(text);
    if (!Array.isArray(read)) return [];
    return read.filter(isKeptChat).filter((chat) => now - Date.parse(chat.at) < CHAT_HOURS * HOUR_MS);
  } catch {
    return [];
  }
}

/** The kept conversations with one put first, in place of what was kept of it. */
export function withChat(chats: KeptChat[], chat: KeptChat): KeptChat[] {
  return [chat, ...withoutChat(chats, chat.id)].slice(0, CHATS_KEPT);
}

/** The turns with one put last, in place of the same turn (by its number) when it was read already. */
export function withTurn(turns: ChatTurn[], turn: ChatTurn): ChatTurn[] {
  return [...turns.filter((each) => each.number < turn.number), turn];
}

export function withoutChat(chats: KeptChat[], id: string): KeptChat[] {
  return chats.filter((chat) => chat.id !== id);
}

/** A turn's parts: its answer (null for a search), its sources, and the rest (warnings, notes) as a report. */
export interface TurnParts {
  answer: AnswerBlock | null;
  sources: Source[];
  rest: ReportBlocks;
}

/** Takes a turn's report apart. The panel that only says every check passed is left out: the facts say it. */
export function turnParts(report: ReportBlocks): TurnParts {
  const answer = report.blocks.find((block) => block.kind === "answer") as AnswerBlock | undefined;
  const sources = report.blocks.find((block) => block.kind === "sources") as SourcesBlock | undefined;
  const isSaid = (block: ReportBlocks["blocks"][number]) => {
    if (block.kind === "findings") return (block as unknown as FindingsBlock).items.length > 0;
    return block.kind !== "answer" && block.kind !== "sources";
  };
  return {
    answer: answer ?? null,
    sources: sources?.sources ?? [],
    rest: { ...report, blocks: report.blocks.filter(isSaid) },
  };
}

/** The sources an answer's marker names: '[1]' -> [1], '[1][3]' -> [1, 3]. */
export function citedNumbers(mark: string): number[] {
  return [...mark.matchAll(/\d+/g)].map((found) => Number(found[0]));
}

/** Where a source is, in a line: 'refund-policy.pdf · p.3'. */
export function sourceName(source: Pick<Source, "name" | "page">): string {
  return source.page === null ? source.name : `${source.name} · p.${source.page}`;
}

/** Whether a source is a file in S3, which the page can show; a web page or a wiki's opens where it lives. */
export function isInS3(uri: string): boolean {
  return uri.startsWith("s3://");
}

/** How much of a passage was marked in the file shown: null when the browser shows the file, not the page. */
export type Marked = "whole" | "parts" | "none" | null;

const MARKED_WORDS: Record<Exclude<Marked, null>, string> = {
  whole: "The passage is marked in the file.",
  parts: "The sentences of the passage found in the file are marked.",
  none: "The passage's words aren't in what's shown here: they're past it, or the file changed since its last sync.",
};

/**
 * Where the document shown is open, in a sentence: at the passage, marked, or at a PDF's page, which Bedrock records
 * for most PDFs; '' when there's nothing to say (a picture).
 */
export function whereOpened(kind: PreviewKind, page: number | null, marked: Marked): string {
  if (marked) return MARKED_WORDS[marked];
  if (kind !== "pdf") return "";
  if (page !== null) return `Open at page ${page}, the one the passage comes from.`;
  return "Bedrock didn't record the passage's page, so the file is open at its start.";
}

/** What to ask a knowledge base nothing has been asked of: questions that suit any documents. */
export const FIRST_QUESTIONS = [
  "What do these documents cover?",
  "List the main topics, with the document each one comes from",
  "What should someone new to this read first?",
];

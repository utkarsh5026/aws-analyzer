/**
 * The agent's artifacts (the pages it makes with show_page), the pure side: the kinds the Make an artifact button
 * offers, the question each asks, whether a question at work is making one and what its panel says meanwhile, which page
 * the panel shows, its versions, and what Change this picked and offers.
 */

import type { AgentPageInfo, AgentTurn } from "../api/agent";
import { sentence, turnKey, type Work, workCalls } from "./agent";
import { ARTIFACT_COMMAND } from "./agentCommands";

export type ArtifactKind = "report" | "walkthrough" | "code" | "cost" | "summary";

export const ARTIFACT_KINDS: { kind: ArtifactKind; title: string; about: string }[] = [
  { kind: "report", title: "Report", about: "What happened, why, and what to do" },
  { kind: "walkthrough", title: "Walkthrough", about: "How it works or fails, a step at a time" },
  { kind: "code", title: "The code", about: "What it does line by line, and the change to make" },
  { kind: "cost", title: "Where the money goes", about: "What it pays for, and the ways to pay less" },
  { kind: "summary", title: "Summary for someone else", about: "Short, with no code and no AWS words" },
];
const READS_CODE = /^(function_|search_code$|find_symbol$|read_notebook_file$)/;
const HAS_COST = /^(function_|bucket_|folder_|table_|vpc_)/;
/** What an answer must have read for a kind to be offered; the others always are. */
const NEEDS: Partial<Record<ArtifactKind, RegExp>> = { code: READS_CODE, cost: HAS_COST };
const NAMES: Partial<Record<ArtifactKind, string>> = { code: "page of the code", cost: "page of the costs" };
const PAGE_TOOLS = ["show_page", "change_page"];
const CHANGE_START = "Change “";
const CHANGE_MESSAGE = "aa-change";
/** What Change this offers, a click each. */
export const CHANGE_IDEAS = ["Shorter", "Plainer words", "More detail"];
const QUESTION_MOST = 140;
const COMMAND = `/${ARTIFACT_COMMAND}`;

/** The kinds an answer can be made into: its code or costs only when it's about something that has them. */
export function kindsFor(turn: AgentTurn): typeof ARTIFACT_KINDS {
  return ARTIFACT_KINDS.filter(({ kind }) => {
    const needed = NEEDS[kind];
    return !needed || turn.calls.some((call) => needed.test(call.name));
  });
}

/** What asks for a page of an answer: the command alone for the last one, which it's about anyway. */
export function artifactRequest(kind: ArtifactKind, turn: AgentTurn, turns: AgentTurn[]): string {
  const last = turns.at(-1);
  if (last && turnKey(last) === turnKey(turn)) return `${COMMAND} ${kind}`;
  const about = turn.question.replace(/\s+/g, " ").slice(0, QUESTION_MOST);
  return `${COMMAND} ${kind} of your answer to "${about}"`;
}

function hasPage(work: Work): boolean {
  return workCalls(work).some((call) => PAGE_TOOLS.includes(call.name));
}

/** Whether the question at work is making a page: it was asked to, or has just sent one. */
export function isMaking(work: Work): boolean {
  const isAsked = work.question === COMMAND || work.question.startsWith(`${COMMAND} `);
  return isAsked || isChanging(work) || hasPage(work);
}

/** Whether the question at work changes a page (the server words it: agent/page_changes.py's PageChange.label). */
export function isChanging(work: Work): boolean {
  return work.question.startsWith(CHANGE_START) || workCalls(work).some((call) => call.name === "change_page");
}

/** What the panel says while a page is made: what's done, in order, and what's being done now. */
export interface Making {
  title: string;
  done: string[];
  now: string;
}

export function makingOf(work: Work): Making {
  const kind = ARTIFACT_KINDS.find((each) => work.question.startsWith(`${COMMAND} ${each.kind}`))?.kind;
  const calls = workCalls(work);
  const running = calls.find((call) => call.state === "run" && !PAGE_TOOLS.includes(call.name));
  const done = calls.filter((call) => call.state !== "run" && !PAGE_TOOLS.includes(call.name));
  const lines = done.map((call) => sentence(call.words));
  const title = `Making your ${(kind && NAMES[kind]) ?? kind ?? "page"}`;
  if (running) return { title, done: lines, now: sentence(running.words) };
  if (hasPage(work)) return { title, done: [...lines, "Drew the page"], now: "Checking it against what was read" };
  if (isChanging(work)) return { title, done: lines, now: "Working out the change" };
  return { title, done: lines, now: "Choosing how to tell it, and writing the page" };
}

/** The last page of the newest answer, when that answer came while the conversation was open; else null. */
export function freshPage(turns: AgentTurn[], fresh: Set<string>): AgentPageInfo | null {
  const last = turns.at(-1);
  return last && fresh.has(turnKey(last)) ? (last.pages.at(-1) ?? null) : null;
}

/** The versions of a page in the conversation, the newest first. */
export function versionsOf(turns: AgentTurn[], page: AgentPageInfo): AgentPageInfo[] {
  const pages = turns.flatMap((turn) => turn.pages).filter((each) => each.series === page.series);
  return pages.sort((one, other) => other.version - one.version);
}

/** What a version is, in a few words: what it changed. */
export function versionWords(page: AgentPageInfo): string {
  return page.what || (page.version === 1 ? "As first made" : "Changed");
}

/**
 * The part a page's Change this says was picked, null for any other message. The page runs scripts nobody checked, so
 * only a whole number of one of its parts is taken, and all it does is open the box to type in.
 */
export function pickedPart(message: unknown, page: AgentPageInfo): number | null {
  if (typeof message !== "object" || message === null) return null;
  const { kind, piece } = message as { kind?: unknown; piece?: unknown };
  if (kind !== CHANGE_MESSAGE || typeof piece !== "number" || !Number.isInteger(piece)) return null;
  return piece >= 1 && piece <= page.parts.length ? piece : null;
}

/** What the box asks for: the part picked by its name, else the page, and the version it starts from when it's old. */
export function changePlaceholder(page: AgentPageInfo, part: number, newest: number): string {
  const name = part ? `“${page.parts[part - 1]}”` : "this page";
  return `What should change in ${name}${page.version < newest ? `, from version ${page.version}` : ""}?`;
}

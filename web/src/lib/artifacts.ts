/**
 * The agent's artifacts (the pages it makes with show_page), the pure side: the kinds the Make an artifact button
 * offers, the question each asks, whether a question at work is making one and what its panel says meanwhile, and which
 * page the panel shows.
 */

import type { AgentPageInfo, AgentTurn } from "../api/agent";
import { sentence, turnKey, type Work, workCalls } from "./agent";
import { ARTIFACT_COMMAND } from "./agentCommands";

export type ArtifactKind = "report" | "walkthrough" | "summary";

export const ARTIFACT_KINDS: { kind: ArtifactKind; title: string; about: string }[] = [
  { kind: "report", title: "Report", about: "What happened, why, and what to do" },
  { kind: "walkthrough", title: "Walkthrough", about: "How it works or fails, a step at a time" },
  { kind: "summary", title: "Summary for someone else", about: "Short, with no code and no AWS words" },
];
const PAGE_TOOL = "show_page";
const QUESTION_MOST = 140;
const COMMAND = `/${ARTIFACT_COMMAND}`;

/** What asks for a page of an answer: the command alone for the last one, which it's about anyway. */
export function artifactRequest(kind: ArtifactKind, turn: AgentTurn, turns: AgentTurn[]): string {
  const last = turns.at(-1);
  if (last && turnKey(last) === turnKey(turn)) return `${COMMAND} ${kind}`;
  const about = turn.question.replace(/\s+/g, " ").slice(0, QUESTION_MOST);
  return `${COMMAND} ${kind} of your answer to "${about}"`;
}

function hasPage(work: Work): boolean {
  return workCalls(work).some((call) => call.name === PAGE_TOOL);
}

/** Whether the question at work is making a page: it was asked to, or has just sent one. */
export function isMaking(work: Work): boolean {
  return work.question === COMMAND || work.question.startsWith(`${COMMAND} `) || hasPage(work);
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
  const running = calls.find((call) => call.state === "run" && call.name !== PAGE_TOOL);
  const done = calls.filter((call) => call.state !== "run" && call.name !== PAGE_TOOL);
  const lines = done.map((call) => sentence(call.words));
  const title = `Making your ${kind ?? "page"}`;
  if (running) return { title, done: lines, now: sentence(running.words) };
  if (hasPage(work)) return { title, done: [...lines, "Drew the page"], now: "Checking it against what was read" };
  return { title, done: lines, now: "Choosing how to tell it, and writing the page" };
}

/** The last page of the newest answer, when that answer came while the conversation was open; else null. */
export function freshPage(turns: AgentTurn[], fresh: Set<string>): AgentPageInfo | null {
  const last = turns.at(-1);
  return last && fresh.has(turnKey(last)) ? (last.pages.at(-1) ?? null) : null;
}

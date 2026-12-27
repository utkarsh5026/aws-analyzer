/**
 * Investigate, the pure side: what a page's problems are when the agent is asked to look into them, the name its
 * sessions have so the page finds them again, and how an investigation stands, in words and as Nim's mood.
 */

import type { AgentCase, CaseStatus, SessionLine } from "../api/agent";
import { aboutThing } from "./agentSessions";
import type { Mood } from "./nim";

/** A problem the page shows, as its finding or cause says it. */
export interface Issue {
  level: string;
  text: string;
}

const SHOW_CASE = "show_case";
const EARLIER_MOST = 3;

/** The name of the investigations about a thing: its own, so the Ask drawer doesn't take one for its conversation. */
export function caseAbout(service: string, name: string): string {
  return `case|${aboutThing(service, name)}`;
}

/** The investigations about a thing, the newest first. */
export function investigationsOf(sessions: SessionLine[], about: string): SessionLine[] {
  return sessions.filter((session) => session.about === about);
}

/** The ones to offer beside the one shown. */
export function earlierOnes(own: SessionLine[], shown: string): SessionLine[] {
  return own.filter((session) => session.id !== shown).slice(0, EARLIER_MOST);
}

/**
 * What a page says is wrong: its findings, else its verdict when that's a warning. A verdict that something failed goes
 * with findings that don't warn of it, which are then only what else to know.
 */
export function issuesOf(findings: { level: string; message: string }[], verdict: Verdict): Issue[] {
  const found = findings.map((finding) => ({ level: finding.level, text: finding.message }));
  const isLeftOut = verdict.tone === "bad" && !found.some((issue) => issue.level === "warn");
  const isAllThereIs = verdict.tone === "warn" && !found.length;
  return isLeftOut || isAllThereIs ? [...found, { level: "warn", text: verdictText(verdict) }] : found;
}

export interface Verdict {
  headline: string;
  detail: string;
  tone: string;
}

export function verdictText(verdict: Verdict): string {
  return [verdict.headline, verdict.detail].filter(Boolean).join(". ");
}

/** What the button for the whole page says: nothing wrong is worth a deeper look, not an investigation. */
export function topLabel(issues: Issue[]): string {
  return issues.some((issue) => issue.level === "warn") ? "Investigate" : "Look deeper";
}

/** A cause in the error logs as a problem to look into. */
export function causeIssue(cause: { kind: string; message: string; count: number; state_says: string }): Issue {
  const times = cause.count === 1 ? "once" : `${cause.count} times`;
  return { level: "warn", text: `${cause.kind} happened ${times} in its logs, ${cause.state_says}: ${cause.message}` };
}

/** A kind of failure of a state machine as a problem to look into. */
export function failureIssue(failure: { title: string; count: number; cause: string }): Issue {
  const times = failure.count === 1 ? "1 execution" : `${failure.count} executions`;
  return { level: "warn", text: `${failure.title} (${times})${failure.cause ? `: ${failure.cause}` : ""}` };
}

/** How a case stands once nothing works on it any more: one that still says it's looking was cut short. */
export type Standing = CaseStatus | "stopped";

export function standingOf(found: AgentCase, isLive: boolean): Standing {
  return found.status === "looking" && !isLive ? "stopped" : found.status;
}

const WORDS: Record<Standing, string> = {
  looking: "Looking into it",
  found: "Cause found",
  likely: "Likely cause",
  not_found: "Cause not found",
  harmless: "Nothing to fix",
  stopped: "Stopped early",
};
const MOODS: Record<Standing, Mood> = {
  looking: "working",
  found: "cheering",
  likely: "",
  not_found: "puzzled",
  harmless: "napping",
  stopped: "worried",
};

export function standingWords(standing: Standing): string {
  return WORDS[standing];
}

export function standingMood(standing: Standing): Mood {
  return MOODS[standing];
}

/** Whether a tool call only draws the case, so the list of checks leaves it out. */
export function isCaseCall(call: { name: string }): boolean {
  return call.name === SHOW_CASE;
}

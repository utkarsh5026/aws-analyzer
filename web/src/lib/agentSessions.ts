/**
 * The agent's sessions, the pure side: a session's address (#/agent/<id>), the list in groups with what needs the user
 * first, the words for what one is doing, what the bar says of them all, and how the day's money stands.
 */

import type { AgentDay, SessionLine, SessionState } from "../api/agent";
import { AGENT_PAGE, type RunningTask } from "./agent";
import type { Route } from "./route";

/** The address of a session, '' for a new one. */
export function sessionAddress(id: string): string {
  return id ? `#/${AGENT_PAGE}/${encodeURIComponent(id)}` : `#/${AGENT_PAGE}`;
}

/** The session an address opens, '' when it's the start of a new one. */
export function sessionIdOf(route: Route): string {
  return route.service === AGENT_PAGE ? route.command : "";
}

/** The name a session has for the thing it was started about, so its page finds it again. */
export function aboutThing(service: string, target: string): string {
  return `${service}|${target}`;
}

/** The newest session about a thing, '' when there's none. */
export function sessionAbout(sessions: SessionLine[], about: string): string {
  return sessions.find((session) => session.about === about)?.id ?? "";
}

export type SessionGroupKey = "needs_you" | "working" | "ended";

export interface SessionGroup {
  key: SessionGroupKey;
  title: string;
  sessions: SessionLine[];
}

const GROUP_OF: Record<SessionState, SessionGroupKey> = {
  needs_you: "needs_you",
  working: "working",
  queued: "working",
  done: "ended",
  failed: "ended",
  stopped: "ended",
};

const GROUPS: { key: SessionGroupKey; title: string }[] = [
  { key: "needs_you", title: "Needs you" },
  { key: "working", title: "Working" },
  { key: "ended", title: "Finished" },
];

/** Whether a session has a question under way, or waiting for its turn. */
export function isUnderWay(session: SessionLine): boolean {
  return GROUP_OF[session.state] === "working";
}

function startsSooner(one: SessionLine, other: SessionLine): number {
  const isOneQueued = Number(one.state === "queued");
  const isOtherQueued = Number(other.state === "queued");
  return isOneQueued - isOtherQueued || one.ahead - other.ahead;
}

/** The list's groups, the ones with something in them: what needs the user, what works (then queues), what ended. */
export function groupSessions(sessions: SessionLine[]): SessionGroup[] {
  return GROUPS.map(({ key, title }) => {
    const own = sessions.filter((session) => GROUP_OF[session.state] === key);
    return { key, title, sessions: key === "working" ? own.sort(startsSooner) : own };
  }).filter((group) => group.sessions.length > 0);
}

/** What goes under a session's title. */
export function underTitle(session: SessionLine): string {
  if (session.state === "queued") return queueWords(session.ahead);
  if (session.state === "working") return workingWords(session);
  return session.more;
}

/** What a session at work is doing, with how many helpers it has at it. */
function workingWords(session: SessionLine): string {
  const doing = session.more || "Working out how to answer";
  if (!session.helpers) return doing;
  return `${session.helpers} helper${session.helpers === 1 ? "" : "s"} · ${doing}`;
}

/** What's running, in counts: '2 helpers, 1 step, 1 other session'. */
export function runningWords(tasks: RunningTask[], others: number): string {
  const helpers = tasks.filter((task) => task.isHelper).length;
  const counts: [number, string][] = [
    [helpers, "helper"],
    [tasks.length - helpers, "step"],
    [others, "other session"],
  ];
  return counts
    .filter(([amount]) => amount > 0)
    .map(([amount, word]) => `${amount} ${word}${amount === 1 ? "" : "s"}`)
    .join(", ");
}

/** Why a queued question hasn't started: how many start before it. */
export function queueWords(ahead: number): string {
  if (!ahead) return "Next in line: starts when one finishes";
  return `Waiting its turn, after ${ahead} other${ahead === 1 ? "" : "s"}`;
}

export interface SessionsBadge {
  text: string;
  tone: "warn" | "working";
  /** Where a click goes: the one session it's about, else the list. */
  target: string;
}

/** What the bar says of the sessions, null when none needs the user or works: the ones that need them first. */
export function sessionsBadge(sessions: SessionLine[]): SessionsBadge | null {
  const needing = sessions.filter((session) => session.state === "needs_you");
  const working = sessions.filter(isUnderWay);
  const [shown, tone] = needing.length ? ([needing, "warn"] as const) : ([working, "working"] as const);
  if (!shown.length) return null;
  const words = tone === "warn" ? (shown.length === 1 ? "needs you" : "need you") : "working";
  const only = shown.length === 1 ? shown[0]?.id : "";
  return { text: `${shown.length} ${words}`, tone, target: sessionAddress(only ?? "") };
}

const NO_CENTS = /\.00$/;

/** '$0.42', or '$10' for whole dollars. */
function dollars(amount: number): string {
  return `$${amount.toFixed(2).replace(NO_CENTS, "")}`;
}

/** How the day's money stands: '$0.42 of $10 today', with the tokens of models whose price isn't known. */
export function dayWords(day: AgentDay): string {
  const spent = `${dollars(day.usd)} of ${dollars(day.usd_limit)} today`;
  return day.unpriced_tokens
    ? `${spent}, and ${day.unpriced_tokens.toLocaleString("en-US")} tokens with no known price`
    : spent;
}

/** A day's limit as typed ('$25', '12.5'), null when it isn't an amount above 0. */
export function readLimit(text: string): number | null {
  const usd = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() && Number.isFinite(usd) && usd > 0 ? usd : null;
}

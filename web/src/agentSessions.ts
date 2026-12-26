/**
 * The agent's sessions as the whole page knows them: asked for from the server again and again (often while one is at
 * work, seldom else, less when the browser shows another tab), so the list, the bar and the Ask drawer say the same.
 * Asking reads nothing from AWS and calls no model.
 */

import { signal } from "@preact/signals";
import { type AgentDay, type AgentSessions, readSessions, type SessionLine } from "./api/agent";
import { isUnderWay } from "./lib/agentSessions";

const WORKING_MS = 1500;
const IDLE_MS = 20_000;
const HIDDEN_MS = 30_000;

/** Every session, the one that changed last first; null until the server first answers. */
export const sessions = signal<SessionLine[] | null>(null);

/** What today's questions cost, null before the first session. */
export const agentDay = signal<AgentDay | null>(null);

let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;

/** Takes the sessions as the server has just said they are. */
export function takeSessions(read: AgentSessions) {
  asked += 1;
  sessions.value = read.sessions;
  agentDay.value = read.day;
}

/** Puts one session's line in the list, first: it has just changed. */
export function putSession(line: SessionLine) {
  asked += 1;
  sessions.value = [line, ...(sessions.value ?? []).filter((session) => session.id !== line.id)];
  askSoon();
}

function pause(): number {
  if (document.visibilityState === "hidden") return HIDDEN_MS;
  return sessions.value?.some(isUnderWay) ? WORKING_MS : IDLE_MS;
}

function askSoon() {
  clearTimeout(timer);
  timer = setTimeout(refreshSessions, pause());
}

/** Asks how the sessions stand now; an answer that something newer overtook is dropped. */
export async function refreshSessions() {
  clearTimeout(timer);
  asked += 1;
  const turn = asked;
  try {
    const read = await readSessions();
    if (turn === asked) takeSessions(read);
  } catch {
    if (turn !== asked) return;
  } finally {
    askSoon();
  }
}

let isFollowing = false;

/** Starts asking, once for the page's life. */
export function followSessions() {
  if (isFollowing) return;
  isFollowing = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshSessions();
  });
  void refreshSessions();
}

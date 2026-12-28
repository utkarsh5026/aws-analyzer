/**
 * How Nim takes the news it tells in the corner (ui/Notices.tsx): how it stands, by what happened and what the words
 * say, and the one gesture it greets each piece of news with. Nothing here cheers or storms: the corner is at the edge
 * of what someone is reading. Pure, so every case is tested here.
 */

import type { Notification } from "../api/notifications";
import type { WatchEvent } from "../api/watch";
import { type Gesture, type Mood, moodOfError } from "./nim";

/** What a piece of news is about, whether it went well or not. */
type Happening = "ran" | "ended" | "answered" | "asks" | "recovered" | "awaited" | "promised";

export interface CornerNews {
  /** Tells one piece of news from the next, so that each is greeted once. */
  key: string;
  happening: Happening;
  isBad: boolean;
  /** What it says, which is where the kind of a failure is read from. */
  words: string;
}

export interface Reaction {
  mood: Mood;
  gesture: Gesture;
}

const GOOD_REACTIONS: Record<Happening, Reaction> = {
  ran: { mood: "", gesture: "blink" },
  ended: { mood: "", gesture: "wave" },
  answered: { mood: "", gesture: "peer" },
  asks: { mood: "asking", gesture: "tilt" },
  recovered: { mood: "relieved", gesture: "sigh" },
  awaited: { mood: "", gesture: "hop" },
  promised: { mood: "", gesture: "blink" },
};

/** The failures with a look of their own; any other gets the warning sign. */
const FAILURE_GESTURES: Partial<Record<Mood, Gesture>> = { locked: "tilt", offline: "sigh", puzzled: "peer" };
const ANY_FAILURE: Reaction = { mood: "worried", gesture: "glance" };

/** How Nim takes one piece of news. */
export function reactionTo(news: CornerNews): Reaction {
  if (!news.isBad || news.happening === "asks") return GOOD_REACTIONS[news.happening];
  const mood = moodOfError(news.words);
  const gesture = FAILURE_GESTURES[mood];
  return gesture ? { mood, gesture } : ANY_FAILURE;
}

function weight(news: CornerNews): number {
  if (news.isBad) return 2;
  return news.happening === "recovered" ? 1 : 0;
}

/** The news Nim reacts to of all that's showing: what went wrong, then what came back, then the first; none for none. */
export function newsThatMatters(showing: CornerNews[]): CornerNews | undefined {
  const heaviest = Math.max(...showing.map(weight));
  return showing.find((news) => weight(news) === heaviest);
}

/** What a title and the line under it say happened, without the thing's name, which may hold any word. */
function saidOf(title: string, more: string): string {
  return `${title.slice(title.indexOf(": ") + 1)} ${more}`;
}

/** What the server's action says when the agent waits for an answer (server/agent_sessions.py). */
const AGENT_ASKS = "Choose";
const ANSWERS = new Set(["agent", "chat"]);

/** News of something the reader started. */
export function newsOfStarted({ id, source, action, tone, title, more }: Notification): CornerNews {
  const answered = ANSWERS.has(source) ? "answered" : "ended";
  const happening = source === "agent" && action === AGENT_ASKS ? "asks" : answered;
  return { key: id, happening, isBad: tone === "bad", words: saidOf(title, more) };
}

/** The promise to tell the end of what the reader left running. */
export function newsOfPromise(ids: string[]): CornerNews {
  return { key: `promised ${ids.join(" ")}`, happening: "promised", isBad: false, words: "" };
}

/** News of a watched thing; `what` is '' for one that couldn't be watched. */
export function newsOfWatched(notice: {
  id: string;
  what: WatchEvent["what"] | "";
  tone: "bad" | "ok";
  title: string;
  more: string;
}): CornerNews {
  const { id, what, tone, title, more } = notice;
  const happening = what === "recovered" ? "recovered" : "awaited";
  return { key: `${id} ${what}`, happening, isBad: tone === "bad", words: saidOf(title, more) };
}

/** News of a command that finished on another tab. */
export function newsOfCommand(notice: { id: number; state: "ready" | "failed" }): CornerNews {
  return { key: `command ${notice.id}`, happening: "ran", isBad: notice.state === "failed", words: "" };
}

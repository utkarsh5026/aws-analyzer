/**
 * What Nim says about the notifications (ui/notifications/), pure: one sentence that sums up what happened since the
 * reader last looked, the place to start, and what can be asked about it, each answered from the list itself. What
 * needs the reader comes first, then what finished, then what's still going.
 */

import type { Notification, NotificationList } from "../api/notifications";
import type { Part } from "../blocks/types";
import { agentAbout } from "./agentCommands";
import type { Mood } from "./nim";
import { FIRST, type NimAnswer, type NimAsk } from "./nimAnswers";
import { lasted } from "./notifications";
import { clockAt } from "./watch";

const LISTED_MOST = 4;

/** The list by what it asks of the reader. */
export interface News {
  /** A failure that goes on, or one of something started, not looked at yet. */
  needs: Notification[];
  /** Went well, not looked at yet. */
  finished: Notification[];
  /** Failed and came back by itself, not looked at yet. */
  recovered: Notification[];
}

export interface Briefing {
  mood: Mood;
  tone: "" | "bad" | "ok";
  headline: string;
  detail: string;
  /** What to open first, null when nothing waits. */
  start: Notification | null;
  asks: NimAsk[];
}

function isNeeding(each: Notification): boolean {
  if (each.state === "going_on") return true;
  return !each.is_read && each.tone === "bad" && each.state === "";
}

export function newsOf(notifications: Notification[]): News {
  const fresh = notifications.filter((each) => !each.is_read);
  return {
    needs: notifications.filter(isNeeding),
    finished: fresh.filter((each) => each.tone === "ok" && each.state === ""),
    recovered: fresh.filter((each) => each.state === "recovered"),
  };
}

function things(count: number): string {
  return count === 1 ? "1 thing" : `${count} things`;
}

/** What else there is to say after the first thing: '3 things finished fine and 1 thing is still going.' */
function rest(finished: number, recovered: number, underWay: number): string {
  const parts = [
    finished ? `${things(finished)} finished fine` : "",
    recovered ? `${things(recovered)} came back without you` : "",
    underWay ? `${things(underWay)} ${underWay === 1 ? "is" : "are"} still going` : "",
  ].filter(Boolean);
  if (!parts.length) return "";
  const last = parts.pop();
  return `${parts.length ? `${parts.join(", ")} and ` : ""}${last}.`;
}

function sentences(...parts: string[]): string {
  return parts.filter(Boolean).join(" ");
}

/** A title as a sentence: the ones ending in a quoted question have their full stop. */
function titleOf({ title }: Notification): string {
  return /[.?!]"?$/.test(title) ? title : `${title}.`;
}

type Words = Omit<Briefing, "asks">;

function wordsOfNeeds([first, ...others]: Notification[], after: string): Words {
  const count = others.length + 1;
  return {
    mood: "flopped",
    tone: "bad",
    headline: count === 1 ? "One thing needs you." : `${count} things need you.`,
    detail: sentences(first ? `${count === 1 ? "It's" : "The newest is"} ${titleOf(first)}` : "", after),
    start: first ?? null,
  };
}

function wordsOfGood(news: News, underWay: number): Words {
  const { finished, recovered } = news;
  const [first] = finished;
  if (!first)
    return {
      mood: "",
      tone: "ok",
      headline:
        recovered.length === 1 ? "One thing broke and came back." : `${recovered.length} things broke and came back.`,
      detail: sentences("They work again, but the cause may still be there.", rest(0, 0, underWay)),
      start: recovered[0] ?? null,
    };
  return {
    mood: "cheering",
    tone: "ok",
    headline: finished.length === 1 ? "It's done, and it went well." : `${finished.length} things finished, all fine.`,
    detail: sentences(finished.length === 1 ? titleOf(first) : "", rest(0, recovered.length, underWay)),
    start: first,
  };
}

function wordsOfQuiet(isEmpty: boolean, underWay: number): Words {
  const quiet = { tone: "" as const, start: null };
  if (underWay)
    return {
      ...quiet,
      mood: "working",
      headline: `I'm keeping an eye on ${things(underWay)} for you.`,
      detail: "Carry on with something else: I'll tell you here, on any page, the moment it ends.",
    };
  if (isEmpty)
    return {
      ...quiet,
      mood: "empty",
      headline: "Nothing to tell you yet.",
      detail:
        "Start something, or open something that's still running, then go do something else. I'll tell you here when it ends.",
    };
  return { ...quiet, mood: "napping", headline: "You're all caught up.", detail: "Nothing new since you last looked." };
}

function textLine(text: string): Part[] {
  return [{ text }];
}

function answered(question: string, headline: string, points: string[], tone = ""): NimAsk {
  const answer: NimAnswer = { question, headline: textLine(headline), points: points.map(textLine), tone };
  return { question, answer };
}

function listed(lines: string[]): string[] {
  const left = lines.length - LISTED_MOST;
  return left > 0 ? [...lines.slice(0, LISTED_MOST), `And ${left} more, below.`] : lines;
}

function askFirst([first, ...others]: Notification[]): NimAsk[] {
  if (!first) return [];
  const isWatched = first.state === "going_on";
  const why = isWatched ? `It has been going on since ${clockAt(first.at)}, so it may be hurting something now.` : "";
  const help = agentLook(first) ? "The agent can look into it for you: ask it on its line below." : "";
  const then = others.length
    ? [
        `Then ${others
          .map((each) => each.title)
          .slice(0, 2)
          .join(", then ")}.`,
      ]
    : [];
  return [answered(FIRST, `Look at ${titleOf(first)}`, [first.more, why, help, ...then].filter(Boolean), "bad")];
}

function askFinished(finished: Notification[]): NimAsk[] {
  if (!finished.length) return [];
  const lines = finished.map((each) => `${clockAt(each.at)} ${each.title}`);
  return [answered("What finished?", "These went well.", listed(lines), "ok")];
}

function askRecovered(recovered: Notification[]): NimAsk[] {
  if (!recovered.length) return [];
  const lines = recovered.map((each) => `${each.title}, for ${lasted(each)}.`);
  const after = "Open one to see what caused it: it can happen again.";
  return [answered("What came back by itself?", "These failed for a while and work again.", [...listed(lines), after])];
}

/** The questions Nim takes about the news. */
function asksAbout(news: News): NimAsk[] {
  return [...askFirst(news.needs), ...askFinished(news.finished), ...askRecovered(news.recovered)];
}

/** What Nim says of the whole list. */
export function briefing({ notifications, under_way }: NotificationList): Briefing {
  const news = newsOf(notifications);
  const underWay = under_way.length;
  const asks = asksAbout(news);
  if (news.needs.length) {
    const after = rest(news.finished.length, news.recovered.length, underWay);
    return { ...wordsOfNeeds(news.needs, after && `The rest is good news: ${after}`), asks };
  }
  if (news.finished.length || news.recovered.length) return { ...wordsOfGood(news, underWay), asks };
  return { ...wordsOfQuiet(!notifications.length, underWay), asks };
}

/** The agent's command that looks into each kind of thing, and the service it runs on. */
const LOOKS_INTO: Record<string, { command: string; service: string }> = {
  function: { command: "why-failing", service: "lambda_functions" },
  "state machine": { command: "failed-runs", service: "stepfunctions" },
  queue: { command: "dead-letters", service: "messaging" },
  api: { command: "api-errors", service: "apigateway" },
  "training job": { command: "training-failed", service: "sagemaker_env" },
  "knowledge base": { command: "sync-status", service: "bedrock_kb" },
};

/** The address that has the agent look into a failure, null for good news or a thing it has no command for. */
export function agentLook(notification: Notification): string | null {
  const cut = notification.thing.indexOf("|");
  const look = LOOKS_INTO[notification.thing.slice(0, cut)];
  if (notification.tone !== "bad" || !look) return null;
  return agentAbout(look.command, look.service, notification.thing.slice(cut + 1));
}

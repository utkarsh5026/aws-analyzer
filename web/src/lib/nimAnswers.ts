/**
 * What Nim can say when asked (ui/nim/Talk.tsx), pure: the question and its answer, taken from what the page has read
 * already. "What do I do first?" comes from a page's findings, whatever the service; an error's answers from its own
 * words, since a server that's gone or a throttled read means the same everywhere. A service's own answers ("Is it
 * serious?") come from its server's page. A question with no answer here isn't offered.
 */

import type { PageFinding } from "../api/errors";
import { cliCommands } from "../blocks/findingParts";
import type { Action, Part } from "../blocks/types";
import { type Mood, moodOfError, moodOfTone } from "./nim";

/** One answer, as a server's page sends it (server/page_parts.py's PageAnswer). */
export interface NimAnswer {
  question: string;
  /** The sentence that answers it. */
  headline: Part[];
  /** The facts behind it. */
  points: Part[][];
  tone: string;
}

/** A question Nim takes: its answer, or the address that answers it, read only once it's asked. */
export type NimAsk = { question: string; answer: NimAnswer } | { question: string; address: string; reading: string };

export const FIRST = "What do I do first?";

/** A sentence that gives a command to run in the terminal between its two halves. */
function run(before: string, command: string, after: string): Part[] {
  return [{ text: before }, { call: command, action: { call: command, cli: true } }, { text: after }];
}

/** An answer written here: its points are sentences, or parts when one gives a command. */
function said(question: string, headline: string, points: (string | Part[])[]): NimAnswer {
  const lines = points.map((point) => (typeof point === "string" ? [{ text: point }] : point));
  return { question, headline: [{ text: headline }], points: lines, tone: "" };
}

/** The questions a server's answers are to. */
export function asksOf(answers: NimAnswer[] | undefined): NimAsk[] {
  return (answers ?? []).map((answer) => ({ question: answer.question, answer }));
}

/** What to do first: the first warning among a page's findings (they come worst first), or nothing to ask. */
export function firstStep(findings: PageFinding[] | undefined): NimAsk[] {
  const warnings = (findings ?? []).filter((finding) => finding.level === "warn");
  const [first] = warnings;
  if (!first) return [];
  const rest = warnings.length - 1;
  const after: Part[][] = rest
    ? [[{ text: `${rest === 1 ? "One more thing" : `${rest} more things`} to fix after that.` }]]
    : [];
  const headline: Part[] = [{ text: "Start with this: " }, ...first.headline];
  return asksOf([{ question: FIRST, headline, points: [...first.points, ...after], tone: "warn" }]);
}

const SERVER_GONE = [
  said("How do I get it back?", "Start aws-analyzer again in your terminal.", [
    "The program this page reads through has stopped, or can't be reached from here.",
    run("Run ", "aws-analyzer serve", " and open the link it prints: each start has a new one."),
  ]),
  said("Did I lose anything?", "No. Nothing in your AWS account changed because of this.", [
    "Your open tabs are kept in this browser. What the page had read, it reads again.",
  ]),
];
const AWS_UNREACHABLE = [
  said("What does this mean?", "aws-analyzer is running, but it can't reach AWS.", [
    "Check the internet connection of the machine it runs on, and its VPN or proxy.",
    "In a VPC with no way out, it needs a NAT gateway or a VPC endpoint for the service.",
    "A region that doesn't exist, or doesn't have the service, looks the same.",
  ]),
];
const SIGN_IN = [
  said("How do I sign in again?", "Sign in to AWS in the terminal, then start aws-analyzer again.", [
    "It uses the AWS sign-in it was started with, and that one has run out or isn't there.",
    run("With IAM Identity Center: ", "aws sso login", "."),
    "With keys in environment variables, set the new ones instead.",
  ]),
];
const THROTTLED = [
  said("Is something broken?", "No. AWS asked for a pause.", [
    "Your account made more requests in a second than AWS allows for this service. Other programs in the account count too.",
    "Wait a few seconds, then read it again.",
  ]),
];
const TOO_SLOW = [
  said("What can I do?", "Try it again, and ask for less if it stays slow.", [
    "The answer took longer than the time allowed for it. A shorter time range or a smaller folder reads faster.",
  ]),
];
const NOT_THERE = [
  said("What can I check?", "The name and the region, first.", [
    "Names are exact, capital letters included.",
    "The page reads the region shown in the top bar: something in another region isn't found.",
    "It may also have been deleted since you last saw it.",
  ]),
];

/** What each kind of error is answered with, the first that fits. */
const ERROR_ANSWERS: [RegExp, NimAnswer[]][] = [
  [/failed to fetch|networkerror|load failed/i, SERVER_GONE],
  [/could ?n.t connect|could not connect|connection (was )?(lost|refused|closed)/i, AWS_UNREACHABLE],
  [
    /expired ?token|token.{0,40}expired|sso.{0,60}expired|loading sso token|unable to locate credentials|no credentials/i,
    SIGN_IN,
  ],
  [/throttl|too many requests|rate exceeded|slow ?down/i, THROTTLED],
  [/timed? ?out/i, TOO_SLOW],
];

/** What can be asked about an error, from its words; none for one that's in nobody's list. */
export function errorAsks(words: string): NimAsk[] {
  const known = ERROR_ANSWERS.find(([pattern]) => pattern.test(words))?.[1];
  if (known) return asksOf(known);
  return moodOfError(words) === "puzzled" ? asksOf(NOT_THERE) : [];
}

/** The commands a sentence of an answer gives, whole, to copy under it. */
export function commandsIn(parts: Part[]): Action[] {
  return cliCommands({ headline: parts, points: [] });
}

/** Nim's mood while it gives an answer: its news' weather, or calm for one that only explains. */
export function moodOfAnswer(answer: NimAnswer): Mood {
  return moodOfTone(answer.tone);
}

/** The words of a sentence's parts, a call or an amount counting as one: what Nim says one after another. */
export function wordCount(parts: Part[]): number {
  return parts.reduce((count, part) => count + ("text" in part ? textWords(part.text).length : 1), 0);
}

/** A text cut into words, each keeping the space after it, so putting them together gives the text back. */
export function textWords(text: string): string[] {
  return text.match(/\s*\S+\s*|\s+/g) ?? [];
}

const WORD_MS = 26;
const TALK_MOST_MS = 1600;

/** How long after the one before it each word appears, so that a long answer isn't waited for. */
export function wordStep(words: number): number {
  return words ? Math.min(WORD_MS, TALK_MOST_MS / words) : WORD_MS;
}

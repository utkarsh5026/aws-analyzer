/**
 * What the Logs tab says about a search asked for in plain words, and about a read that wasn't enough, none of it
 * asking the server: what's sent with the request (the fields the function logs and how long its runs took, never a
 * line), the search's parts as the strip shows them, and what the read's limit left out.
 */

import type { ReadMore, RunsPage } from "../api/types";

const PLAIN_WORDS_FROM = 4;
const OPERATORS = /\b(?:AND|OR|NOT)\b|[<>=~"{}[\]]/;

/** The search a request came to (server/log_ask.py). */
export interface AskedSearch {
  asked: string;
  search: string;
  where: string;
  since: string;
  until: string;
  sort: string;
  group: string;
  /** How a vague word was read: "'Slow' is over 5 s." */
  note: string;
  /** It asks for a why or a how, which finding runs can't answer. */
  is_question: boolean;
}

/** What POST /api/lambda_functions/ask-logs is sent. */
export interface AskBody {
  words: string;
  fields: string[];
  seen: {
    runs: number;
    median_ms: number | null;
    slowest_ms: number | null;
    timeout_s: number;
    window: string;
  };
  zone: string;
}

function middleOf(sorted: number[]): number | null {
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

/** A request with what helps read it: the fields the function logs, its runs' times, and the time the tab shows. */
export function askBody(words: string, page: RunsPage | null, window: string, zone: string): AskBody {
  const times = (page?.runs ?? [])
    .map((run) => run.duration_ms)
    .filter((time): time is number => time !== null)
    .sort((left, right) => left - right);
  return {
    words,
    fields: (page?.fields ?? []).filter((field) => field.logged).map((field) => field.name),
    seen: {
      runs: times.length,
      median_ms: middleOf(times),
      slowest_ms: times[times.length - 1] ?? null,
      timeout_s: page?.timeout_s ?? 0,
      window,
    },
    zone,
  };
}

/** Whether text looked for as it is reads like a request instead: several words, and nothing a search is written with. */
export function readsAsRequest(text: string): boolean {
  return text.trim().split(/\s+/).length >= PLAIN_WORDS_FROM && !OPERATORS.test(text);
}

/** One part of a search as a chip: what it says, and the search without it. */
export interface SearchPart {
  label: string;
  text: string;
  without: { search: string; where: string };
}

/** The parts of a search that has words and a condition, each with what's left when it's taken off. */
export function searchParts(search: string, where: string): SearchPart[] {
  if (!where) return [];
  return [
    { label: "Lines hold", text: search, without: { search: where, where: "" } },
    { label: "Runs with", text: where, without: { search, where: "" } },
  ];
}

const count = (amount: number) => amount.toLocaleString("en-US");

/** What the read's limit left out, in a sentence or two; `when` writes a moment as the page does. */
export function moreWords(more: ReadMore, when: (iso: string) => string): string {
  const parts: string[] = [];
  if (more.covered_from) {
    parts.push(
      `You asked for logs since ${when(more.since)}, but this search stopped at its limit and only got back to ${when(more.covered_from)}.`,
    );
  } else if (more.found > more.read) {
    parts.push(
      `The words are in ${count(more.found)} places, and only the newest ${count(more.read)} were read whole.`,
    );
  } else {
    parts.push("This search stopped at its limit before the end of the time you asked for.");
  }
  if (!more.next) parts.push("That's the most one search reads: pick a shorter time, or add words to narrow it.");
  return parts.join(" ");
}

/** What raising the limit gets: 'from 3,000 to 30,000 log lines, which should cover all of it'. */
export function raiseWords(more: ReadMore): string {
  if (!more.next) return "";
  const reach = more.is_enough ? "which should cover all of it" : "which goes further back, but may not reach the end";
  return `Raise the limit from ${count(more.limit)} to ${count(more.next)} log lines, ${reach}? Reading them is free, but takes longer.`;
}

/** The days a log group no longer has: 'This function's logs are kept for 7 days, so ...'. */
export function keptWords(kept: { days: number; asked_days: number }): string {
  const days = kept.days === 1 ? "1 day" : `${kept.days} days`;
  return `This function's logs are kept for ${days}, so nothing older is left of the ${kept.asked_days} days you asked for.`;
}

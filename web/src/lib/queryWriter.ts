/**
 * The Query writer's words and choices, pure: the requests worth starting from on a table, what to ask of a query it
 * wrote, why a request can't be sent yet, the numbers of a query, and which of the queries written so far to show.
 */

import type { AccessPath, TablePage } from "../api/dynamodb";
import type { QueryDraft, QueryStep, WriterRequest, WriterTurn } from "../api/queryWriter";
import { countWords } from "./apiPage";
import { smallMoney } from "./queryAdvisor";
import { QUERY_TAB, tablePage, unitsWords } from "./tablePage";

/** The ways to ask on the Query tab: in words, by picking fields (no model needed), or with a query to check. */
export type AskMode = "words" | "fields" | "check";
export const CHECK_MODE: AskMode = "check";
export const FIELDS_MODE: AskMode = "fields";
export const WORDS_MODE: AskMode = "words";
const MODES = new Set<string>([WORDS_MODE, FIELDS_MODE, CHECK_MODE]);
export const STARTERS_SHOWN = 4;
const RUNS = 1000;
const DATE_LIKE = /(date|time|created|updated|_at$|day|month)/i;

/** What to ask of a query, each a button: its words, and what's sent. */
export interface FollowAsk {
  label: string;
  words: string;
}

export const FOLLOW_ASKS: FollowAsk[] = [
  { label: "Why this way?", words: "Why is the query built this way? Explain it from first principles." },
  { label: "Make it cheaper", words: "Can it be cheaper? Show me one that reads less, or tell me why none does." },
  { label: "What could go wrong?", words: "What could go wrong with this query as the table grows, and what do I do?" },
];

/** The way to ask an address names, '' when it names none; what's picked means fields, as an old advisor's address does. */
export function askModeOf(args: Record<string, string>): AskMode | "" {
  if (MODES.has(args.mode ?? "")) return args.mode as AskMode;
  return args.known || args.tab === "advisor" ? FIELDS_MODE : "";
}

/** The Query tab, on one way to ask when it's named. */
export function writerRoute(table: string, mode: AskMode | "" = ""): string {
  return tablePage(table, QUERY_TAB, mode ? { mode } : {});
}

function starterFor(path: AccessPath): string {
  const sort = path.sort_key;
  if (!sort) return `Everything with one ${path.partition_key}`;
  if (DATE_LIKE.test(sort)) return `The 20 newest for one ${path.partition_key}, by ${sort}`;
  return `Everything under one ${path.partition_key}, in order of ${sort}`;
}

/** Requests worth starting from, worked out from the table's keys and indexes: the easy ones, then the hard. */
export function startersFor(page: TablePage): string[] {
  const indexed = page.paths.filter((path) => path.index);
  const [first] = indexed.length ? indexed : page.paths;
  const label = first?.partition_key ?? "key";
  const byKey = [...indexed, ...page.paths.filter((path) => !path.index)].map(starterFor);
  const hard = [`How many items are there for each ${label}?`, "The items of the last 7 days, whatever their key"];
  return [...new Set([...byKey.slice(0, 2), ...hard])].slice(0, STARTERS_SHOWN);
}

/** Why a request can't be sent yet, '' when it can. */
export function whyNotAsk(request: WriterRequest, isCheck: boolean): string {
  if (isCheck && !request.code.trim()) return "Paste the query first";
  if (!isCheck && !request.words.trim()) return "Say what you want first";
  return "";
}

/** The words a request shows as: what was typed, or, for a query pasted without any, the question it asks. */
export function requestWords(asked: { words: string }): string {
  return asked.words.trim() || "What's wrong with this query?";
}

/** The turns that wrote a query, in order: each is a version. */
export function versionsOf(turns: WriterTurn[]): WriterTurn[] {
  return turns.filter((turn) => turn.draft !== null);
}

/** The version to show: the one picked, else the newest; null before there's any. */
export function shownVersion(turns: WriterTurn[], picked: number): WriterTurn | null {
  const versions = versionsOf(turns);
  return versions.find((turn) => turn.number === picked) ?? versions.at(-1) ?? null;
}

/** The numbers of a whole query: its reads' added up. */
export interface DraftNumbers {
  found: number;
  examined: number;
  units: number;
  /** What running it a thousand times costs, null on provisioned capacity. */
  thousandRuns: number | null;
  isPartial: boolean;
}

/** A query's numbers. A Scan counts as the whole table, since that's what running it reads. */
export function draftNumbers(draft: QueryDraft): DraftNumbers {
  const sum = (value: (step: QueryStep) => number) => draft.steps.reduce((total, step) => total + value(step), 0);
  const isPriced = draft.steps.every((step) => step.cost !== null);
  return {
    found: sum((step) => step.found),
    examined: sum((step) => step.examined),
    units: sum((step) => step.whole_units ?? step.read_units),
    thousandRuns: isPriced ? sum((step) => step.cost ?? 0) * RUNS : null,
    isPartial: draft.steps.some((step) => step.is_partial),
  };
}

/** How much of what's read is thrown away, in words: '' when nothing is. */
export function wasteWords({ found, examined }: DraftNumbers): string {
  if (!examined || found >= examined) return "";
  return `${countWords(examined - found)} read and left out`;
}

export function moneyWords(numbers: DraftNumbers): string {
  if (numbers.thousandRuns === null) return "in your capacity";
  return smallMoney(numbers.thousandRuns).replace("under ", "<\u00a0");
}

/** A read in a few words: 'Query on by-status, newest first, at most 20'. */
export function stepWords(step: QueryStep): string {
  const kind = { query: "Query", scan: "Scan", get: "GetItem" }[step.operation] ?? step.operation;
  const where = step.index ? `on the index ${step.index}` : `on ${step.table}`;
  const order = step.operation === "query" ? (step.descending ? ", highest or newest first" : "") : "";
  return `${kind} ${where}${order}${step.limit ? `, at most ${countWords(step.limit)}` : ""}`;
}

export function unitsLabel(units: number): string {
  return units === 1 ? "read unit" : "read units";
}

/** What trying a read took: '12 of 480 items, 3.5 read units'. */
export function triedWords(step: QueryStep): string {
  const items =
    step.found === step.examined
      ? `${countWords(step.found)}`
      : `${countWords(step.found)} of ${countWords(step.examined)}`;
  const units = `${unitsWords(step.read_units)} ${unitsLabel(step.read_units)}`;
  return `${items} item${step.examined === 1 ? "" : "s"}, ${units}${step.is_partial ? " for its start" : ""}`;
}

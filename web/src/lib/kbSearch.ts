/**
 * The pure side of a knowledge base's Search tab: its three ways to ask (one question's passages, the same question
 * under several search settings, a list of test questions), what the address holds of each, the API's address that
 * answers it, and how its results read in words.
 */

import type { ListedKb, ListedSource } from "../api/kbList";
import { type MenuGroup, oneGroup, plainOption, withPicked } from "./menu";

export const SEARCH_TAB = "search";

export type SearchMode = "search" | "compare" | "questions";

/** One way to ask: what its button says, the part of the API that answers and what it's for, in a sentence. */
export interface SearchModeInfo {
  key: SearchMode;
  label: string;
  endpoint: "search" | "compare" | "check";
  about: string;
  /** What its button to ask says. */
  go: string;
}

export const SEARCH_MODES: SearchModeInfo[] = [
  {
    key: "search",
    label: "Search",
    endpoint: "search",
    about: "The passages a question finds, best first: what an answer would be written from.",
    go: "Search",
  },
  {
    key: "compare",
    label: "Compare settings",
    endpoint: "compare",
    about: "The same question by meaning and by meaning with keywords, 5 and 10 passages each: which finds more?",
    go: "Compare",
  },
  {
    key: "questions",
    label: "Test questions",
    endpoint: "check",
    about: "Questions whose right file you know: how often is it found, and how high does it rank?",
    go: "Check them",
  },
];

/** What the tab asks: the question (or the test questions, a line each) and how to search. */
export interface SearchAsk {
  mode: SearchMode;
  question: string;
  /** 'question | file' lines. */
  cases: string;
  /** How many passages, '' for the usual 5. */
  n: string;
  /** SEMANTIC, HYBRID or '' to let Bedrock decide. */
  type: string;
  /** A data source's ID or name, '' for all of them. */
  source: string;
  /** A metadata filter as text: 'team = billing; year >= 2024'. */
  where: string;
  /** 'True' to have a reranking model order the passages again. */
  rerank: string;
}

export const PASSAGE_COUNTS = ["5", "10", "20"];
const PASSAGE_NOTES: Record<string, string> = {
  "5": "What Bedrock gives an answer by default",
  "10": "More to answer from, a little more to pay for",
  "20": "To see how far down the right file is",
};
/** The Passages menu: how many come back, and what each is for. */
export const PASSAGE_MENU: MenuGroup[] = oneGroup(
  PASSAGE_COUNTS.map((count) => ({ ...plainOption(count), note: PASSAGE_NOTES[count] ?? "" })),
);
export const SEARCH_TYPES = [
  { value: "", label: "Bedrock decides", note: "It picks one of the two below for your vector store" },
  { value: "SEMANTIC", label: "By meaning", note: "Finds passages that say it in other words" },
  { value: "HYBRID", label: "By meaning and keywords", note: "Finds exact names, codes and IDs too" },
];
export const SEARCH_TYPE_MENU: MenuGroup[] = oneGroup(
  SEARCH_TYPES.map((type) => ({ ...plainOption(type.value, type.label), note: type.note })),
);

/** The Data source menu: every one, then each with where its files are; the address's one is kept. */
export function sourceMenu(sources: ListedSource[], picked: string): MenuGroup[] {
  const listed = sources.map((source) => ({
    ...plainOption(source.name),
    isName: true,
    note: source.location || source.kind,
  }));
  return withPicked([...oneGroup([plainOption("", "All of them")]), ...oneGroup(listed)], picked);
}

const SEPARATOR = "|";
const FIELDS = ["question", "cases", "n", "type", "source", "where", "rerank"] as const;

/** The way to ask an address names, Search when it names none or one there isn't. */
export function modeOf(key: string | undefined): SearchModeInfo {
  return SEARCH_MODES.find((mode) => mode.key === key) ?? (SEARCH_MODES[0] as SearchModeInfo);
}

/** What the address holds of the tab's question. */
export function askOf(args: Record<string, string>): SearchAsk {
  const [question = "", cases = "", n = "", type = "", source = "", where = "", rerank = ""] = FIELDS.map(
    (field) => args[field] ?? "",
  );
  return { mode: modeOf(args.mode).key, question, cases, n, type, source, where, rerank };
}

/** The tab's options for the address: only what its way of asking uses, empty ones left out. */
export function askOptions(ask: SearchAsk): Record<string, string> {
  const { mode, question, cases, n, type, source, where, rerank } = ask;
  const shared = { source, where };
  const options: Record<SearchMode, Record<string, string>> = {
    search: { question, n, type, rerank, ...shared },
    compare: { mode, question, ...shared },
    questions: { mode, cases, n, type, ...shared },
  };
  const filled = Object.entries(options[mode]).map(([key, value]) => [key, value.trim()]);
  return Object.fromEntries(filled.filter(([, value]) => value));
}

/** The test questions read from their lines, and the lines (from 1) that name no expected file. */
export interface TestCases {
  pairs: [string, string][];
  unread: number[];
}

/** 'How long do refunds take? | refund-policy.pdf' lines as pairs; the last | parts them, so a question may hold one. */
export function parseCases(text: string): TestCases {
  const found: TestCases = { pairs: [], unread: [] };
  for (const [index, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    const at = line.lastIndexOf(SEPARATOR);
    const question = line.slice(0, Math.max(at, 0)).trim();
    const expected = line.slice(at + 1).trim();
    if (question && expected) found.pairs.push([question, expected]);
    else found.unread.push(index + 1);
  }
  return found;
}

/** Why the tab can't ask yet, in words, or '' when it can. */
export function whyNotYet(ask: SearchAsk): string {
  if (ask.mode !== "questions") return ask.question.trim() ? "" : "Type a question first.";
  const { pairs, unread } = parseCases(ask.cases);
  if (unread.length) {
    const lines = `${unread.length === 1 ? "Line" : "Lines"} ${unread.join(", ")}`;
    return `${lines}: write the question, then |, then the file that should answer it.`;
  }
  return pairs.length ? "" : "Write a question per line, then |, then the file that should answer it.";
}

/** The API's address that answers `ask` on `name`, or null while there's nothing to ask. */
export function askAddress(name: string, ask: SearchAsk): string | null {
  if (whyNotYet(ask)) return null;
  const { mode, question, n, type, source, where, rerank } = ask;
  const texts: Record<SearchMode, Record<string, string>> = {
    search: { question, n, search_type: type, rerank: rerank ? "true" : "" },
    compare: { question },
    questions: { cases: JSON.stringify(parseCases(ask.cases).pairs), n, search_type: type },
  };
  const filled = Object.entries({ ...texts[mode], source, where }).filter(([, value]) => value.trim());
  return `api/bedrock_kb/kbs/${encodeURIComponent(name)}/${modeOf(mode).endpoint}?${new URLSearchParams(filled)}`;
}

/** The data sources of the knowledge base a page names (by name or ID), [] until the list is read. */
export function sourcesOf(kbs: ListedKb[], name: string): ListedSource[] {
  return kbs.find((kb) => kb.ref === name || kb.id === name || kb.name === name)?.sources ?? [];
}

/** evaluate()'s cases, [[question, file], ...], as the tab's lines, or null when they aren't pairs of text. */
export function casesText(cases: unknown): string | null {
  if (!Array.isArray(cases)) return null;
  const isPair = (each: unknown): each is [string, string] =>
    Array.isArray(each) && each.length === 2 && each.every((part) => typeof part === "string");
  return cases.every(isPair) ? cases.map(([question, file]) => `${question} | ${file}`).join("\n") : null;
}

const SMALLEST_COST = 0.01;

/** What a few searches cost: 'under $0.01', '$0.12'. */
export function costWords(dollars: number): string {
  return dollars < SMALLEST_COST ? `under $${SMALLEST_COST}` : `$${dollars.toFixed(2)}`;
}

/** 0.34 -> '0.3 s'. */
export function tookSeconds(seconds: number): string {
  return `${seconds.toFixed(1)} s`;
}

/** A passage's metadata as short labels: ['team: billing', 'year: 2024']. */
export function metadataLabels(metadata: Record<string, unknown>): string[] {
  return Object.entries(metadata).map(
    ([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
  );
}

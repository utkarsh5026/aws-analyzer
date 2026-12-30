/**
 * A Bedrock knowledge base's own page (`#/bedrock_kb/@kb/support-docs`): its tabs, where a call goes on it, and the pure side of its Files tab: which files a state
 * chip and the search keep, and in which order.
 */

import type { KbFile, StateCount } from "../api/kb";
import type { Command } from "../api/types";
import type { Action } from "../blocks/types";
import { isInS3 } from "./chat";
import { askOptions, casesText, SEARCH_TAB, type SearchAsk } from "./kbSearch";
import { type MenuGroup, oneGroup, plainOption } from "./menu";
import { pageRoute, routeFor } from "./route";

export const BEDROCK_KB = "bedrock_kb";
export const KB_KIND = "kb";
export const KB_FIRST_TAB = "overview";
export const FILES_TAB = "files";
export const CONNECTIONS_TAB = "connections";
export const SYNCS_TAB = "syncs";
export const CHAT_TAB = "chat";
export const ALL_STATES = "";

/** One tab of a knowledge base's page: what the address calls it, and what it says. */
export interface KbTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  /** What's on it, a few words each. */
  shows: string[];
  /** Where it reads from. */
  reads: string;
}

export const KB_TABS: KbTab[] = [
  {
    key: KB_FIRST_TAB,
    label: "Overview",
    about: "Can it answer from all its files, and what should I fix first?",
    shows: [
      "Every file as a square in its state's colour",
      "Its syncs, how it's built and its cost",
      "What to fix first",
    ],
    reads: "Bedrock's settings, syncs and document list, and the bucket",
  },
  {
    key: CONNECTIONS_TAB,
    label: "Connections",
    about: "What is it connected to, and what stops if one of them goes away?",
    shows: [
      "Its buckets and sites, the model, the vector database",
      "The index, and what each of its fields holds",
      "The agents that search it, and the role it runs as",
    ],
    reads: "Bedrock's settings and agents, OpenSearch's index, and IAM's policy simulator",
  },
  {
    key: FILES_TAB,
    label: "Files",
    about: "Which files made it in, and which didn't?",
    shows: [
      "Every file beside Bedrock's record of it",
      "Failed, changed, new and skipped files",
      "A file's chunks, and a test question",
    ],
    reads: "Bedrock's document list and the bucket",
  },
  {
    key: SYNCS_TAB,
    label: "Syncs",
    about: "Are my files synced? Sync them from here",
    shows: [
      "How many files of each data source are synced",
      "A button that starts a sync, followed file by file",
      "What each sync added, changed, deleted and failed on",
    ],
    reads: "Bedrock's ingestion jobs; starting one needs bedrock:StartIngestionJob",
  },
  {
    key: SEARCH_TAB,
    label: "Search",
    about: "Does a question find the right passages?",
    shows: [
      "The passages a question finds, best first",
      "The same question under other search settings",
      "Test questions checked against the files that should answer them",
    ],
    reads: "Bedrock's Retrieve, no model writes an answer",
  },
  {
    key: CHAT_TAB,
    label: "Chat",
    about: "What does it answer, and from which passages?",
    shows: [
      "Answers written as you watch, each citing its sources",
      "Follow-up questions, and earlier conversations",
      "The model and the settings every question is sent with",
    ],
    reads: "Bedrock's RetrieveAndGenerate, with the model you pick",
  },
];

const FILE_COMMANDS = new Set(["file", "search_file"]);
const KB_FIRST_COMMANDS = new Set(["kb_info", "syncs", "files", "documents", "unsynced"]);
const FILES_COMMANDS = new Set(["files", "documents", "unsynced"]);
const SEARCH_COMMANDS = new Set(["search", "compare", "evaluate"]);
/** documents()'s statuses as the Files tab's states. */
const STATE_OF_STATUS: Record<string, string> = { FAILED: "failed", INDEXED: "indexed" };

/** The tab an address names, the first when it names none or one there isn't. */
export function kbTabOf(args: Record<string, string>): KbTab {
  return KB_TABS.find((tab) => tab.key === args.tab) ?? (KB_TABS[0] as KbTab);
}

/** A knowledge base's page, on a tab (the first when '') with options for it. */
export function kbPage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(BEDROCK_KB, KB_KIND, name, tab && tab !== KB_FIRST_TAB ? { tab, ...options } : options);
}

/** A call's option as a form box holds it, or null for one a box can't (a list, a dict). */
export function asText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  return null;
}

/** The knowledge base a call names (kb=, or the first argument of kb_info, syncs, files and the like), '' when none. */
function kbNamed(action: Action): string {
  const named = asText(action.kwargs?.kb);
  if (named) return named;
  return KB_FIRST_COMMANDS.has(action.command ?? "") ? (asText(action.args?.[0]) ?? "") : "";
}

function filesOptions(action: Action): Record<string, string> | null {
  const kwargs = action.kwargs ?? {};
  if (action.command === "unsynced") return {};
  if (action.command === "documents") return { state: STATE_OF_STATUS[asText(kwargs.status) ?? ""] ?? "" };
  if (action.command === "files") {
    return { state: asText(kwargs.status) ?? "", search: asText(kwargs.match) ?? "" };
  }
  const path = asText(action.args?.[0]);
  if (!path) return null;
  const question = action.command === "search_file" ? (asText(action.args?.[1]) ?? "") : "";
  return { file: path, ask: question };
}

/** A search(), compare() or evaluate() call as the Search tab asks it, or null for one its form can't hold. */
function searchAsked(action: Action): SearchAsk | null {
  const { kb: _kb, ...kwargs } = action.kwargs ?? {};
  const isPlain = Object.entries(kwargs).every(([key, value]) => key === "cases" || asText(value) !== null);
  const isTest = action.command === "evaluate";
  const first = action.args?.[0] ?? kwargs[isTest ? "cases" : "question"];
  const asked = isTest ? casesText(first) : asText(first);
  if (!isPlain || !asked) return null;
  const option = (key: string) => asText(kwargs[key]) ?? "";
  return {
    mode: isTest ? "questions" : action.command === "compare" ? "compare" : "search",
    question: isTest ? "" : asked,
    cases: isTest ? asked : "",
    n: asText(action.args?.[1]) ?? option("n"),
    type: option("search_type"),
    source: option("data_source"),
    where: option("where"),
    rerank: option("rerank"),
  };
}

/** A knowledge base's Chat tab, with a question written in its box (not sent) when there's one. */
export function kbChatPage(name: string, question = ""): string {
  return kbPage(name, CHAT_TAB, { question });
}

/**
 * Where a call goes on `name`'s page: kb_info() -> Overview, syncs() -> Syncs, files(status='failed') and
 * documents(status='FAILED') -> Files with that chip, file('policies/a.pdf') -> Files with the file open,
 * search_file(path, question) -> the same with the question asked, search(), compare() and evaluate() -> Search,
 * asked, and ask() -> Chat, with the question in its box; null for a call about another knowledge base or a command with no place here.
 */
export function kbPageForAction(name: string, action: Action): string | null {
  const kb = kbNamed(action);
  const isAboutIt = kb === "" || kb === name;
  if (!isAboutIt || !action.command || action.cli) return null;
  if (action.command === "kb_info") return kbPage(name);
  if (action.command === "syncs") return kbPage(name, SYNCS_TAB);
  if (action.command === "ask") return kbChatPage(name, asText(action.args?.[0]) ?? "");
  if (SEARCH_COMMANDS.has(action.command)) {
    const asked = searchAsked(action);
    return asked ? kbPage(name, SEARCH_TAB, askOptions(asked)) : null;
  }
  const isFilesCall = FILES_COMMANDS.has(action.command) || FILE_COMMANDS.has(action.command);
  if (!isFilesCall) return null;
  const options = filesOptions(action);
  return options ? kbPage(name, FILES_TAB, options) : null;
}

/** A call's arguments as its command's form texts, positional ones by the parameters' order; null if one can't be. */
export function formTextsOf(command: Command, action: Action): Record<string, string> | null {
  const texts: Record<string, string> = {};
  const positions = command.parameters.filter((parameter) => parameter.positional);
  for (const [index, value] of (action.args ?? []).entries()) {
    const parameter = positions[index];
    const text = asText(value);
    if (!parameter || text === null) return null;
    texts[parameter.name] = text;
  }
  for (const [key, value] of Object.entries(action.kwargs ?? {})) {
    const text = asText(value);
    if (text === null) return null;
    texts[key] = text;
  }
  return texts;
}

/** Where a call goes from a knowledge base's page: its place on the page, else its command's page, run. */
export function kbActionRoute(name: string, action: Action, commands: Command[]): string | null {
  const onPage = kbPageForAction(name, action);
  if (onPage) return onPage;
  const command = commands.find((each) => each.name === action.command);
  const texts = command ? formTextsOf(command, action) : null;
  return command && texts ? routeFor(BEDROCK_KB, command.name, { ...texts, run: "1" }) : null;
}

/** Whether a file was found in its bucket, so S3's browser can open it: a deleted one, or a web page, wasn't. */
export function isStillInS3(file: KbFile): boolean {
  return isInS3(file.uri) && file.size !== null;
}

/** One way to order the file list. */
export interface FileSort {
  key: string;
  label: string;
  /** Which end comes first. */
  note: string;
}

export const FILE_SORTS: FileSort[] = [
  { key: "", label: "Problems first", note: "Failed, changed and new files on top" },
  { key: "name", label: "Name", note: "A to Z" },
  { key: "changed", label: "Changed in S3", note: "Newest first" },
  { key: "size", label: "Size", note: "Largest first" },
];
export const FILE_SORT_MENU: MenuGroup[] = oneGroup(
  FILE_SORTS.map((sort) => ({ ...plainOption(sort.key, sort.label), note: sort.note })),
);

const TYPE_MARK = ".";

function timeOf(iso: string | null): number {
  return iso ? Date.parse(iso) : 0;
}

function matchesWord(file: KbFile, word: string): boolean {
  if (word.startsWith(TYPE_MARK) && word.length > 1) return file.type === word.slice(1);
  const haystack = `${file.key} ${file.note} ${file.reason} ${file.data_source} ${file.state_label}`.toLowerCase();
  return haystack.includes(word);
}

/** Whether a file holds every word of a search ('.pdf' keeps that type of file). */
export function matchesSearch(file: KbFile, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => matchesWord(file, word));
}

const SORTERS: Record<string, (first: KbFile, second: KbFile) => number> = {
  name: (first, second) => first.key.localeCompare(second.key),
  changed: (first, second) => timeOf(second.modified) - timeOf(first.modified),
  size: (first, second) => (second.size ?? -1) - (first.size ?? -1),
};

/** The files a state chip and a search keep, in the order picked (the server's, problems first, by default). */
export function filesShown(files: KbFile[], { state = ALL_STATES, search = "", sort = "" } = {}): KbFile[] {
  const kept = files.filter((file) => (state === ALL_STATES || file.state === state) && matchesSearch(file, search));
  const sorter = SORTERS[sort];
  return sorter ? [...kept].sort(sorter) : kept;
}

/** How many of the files each state chip keeps once the search has narrowed them, 'All' first. */
export function chipCounts(files: KbFile[], counts: StateCount[], search: string): Record<string, number> {
  const searched = files.filter((file) => matchesSearch(file, search));
  const shown: Record<string, number> = { [ALL_STATES]: searched.length };
  for (const count of counts) shown[count.state] = searched.filter((file) => file.state === count.state).length;
  return shown;
}

/** The file beside `uri` in a list (step -1 is the one before), or null at either end. */
export function stepFile(files: KbFile[], uri: string, step: number): KbFile | null {
  const index = files.findIndex((file) => file.uri === uri);
  return index < 0 ? null : (files[index + step] ?? null);
}

/** Where a file's best passage ranks, in words: '#2 of the top 20', 'not in the top 20'. */
export function rankWords(rank: number | null, across: number): string {
  return rank ? `#${rank} of the top ${across}` : `not in the top ${across}`;
}

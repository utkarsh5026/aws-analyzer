/**
 * A Bedrock knowledge base's own page (`#/bedrock_kb/@kb/support-docs`): its tabs, each the command that draws it or
 * one the page draws itself (Files), where a call goes on it, and the pure side of its Files tab: which files a state
 * chip and the search keep, and in which order.
 */

import type { KbFile, StateCount } from "../api/kb";
import type { Command } from "../api/types";
import type { Action } from "../blocks/types";
import { pageRoute, routeFor } from "./route";

export const BEDROCK_KB = "bedrock_kb";
export const KB_KIND = "kb";
export const KB_FIRST_TAB = "overview";
export const FILES_TAB = "files";
export const ALL_STATES = "";

/** One tab of a knowledge base's page: what the address calls it, what it says, and the command that draws it. */
export interface KbTab {
  key: string;
  label: string;
  /** '' for a tab the page draws itself (Files). */
  command: string;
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
    command: "kb_info",
    about: "Can it answer from all its files, and what should I fix first?",
    shows: [
      "Every file as a square in its state's colour",
      "Its syncs, how it's built and its cost",
      "What to fix first",
    ],
    reads: "Bedrock's settings, syncs and document list, and the bucket",
  },
  {
    key: FILES_TAB,
    label: "Files",
    command: "",
    about: "Which files made it in, and which didn't?",
    shows: [
      "Every file beside Bedrock's record of it",
      "Failed, changed, new and skipped files",
      "A file's chunks, and a test question",
    ],
    reads: "Bedrock's document list and the bucket",
  },
  {
    key: "syncs",
    label: "Syncs",
    command: "syncs",
    about: "When did it last sync, and what did each sync do?",
    shows: ["Each ingestion job, newest first", "Files added, changed, deleted and failed"],
    reads: "Bedrock's ingestion jobs",
  },
];

const PAGE_ONLY = new Set(["tab", "file", "state", "search", "ask", "sort"]);
const FILE_COMMANDS = new Set(["file", "search_file"]);

/** The tab an address names, the first when it names none or one there isn't. */
export function kbTabOf(args: Record<string, string>): KbTab {
  return KB_TABS.find((tab) => tab.key === args.tab) ?? (KB_TABS[0] as KbTab);
}

/** A knowledge base's page, on a tab (the first when '') with options for it. */
export function kbPage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(BEDROCK_KB, KB_KIND, name, tab && tab !== KB_FIRST_TAB ? { tab, ...options } : options);
}

/** A tab's options as its command's form texts: the address's, without what only the page reads. */
export function kbCommandArguments(name: string, args: Record<string, string>): Record<string, string> {
  const options = Object.entries(args).filter(([key]) => !PAGE_ONLY.has(key));
  return { kb: name, ...Object.fromEntries(options) };
}

/** A call's option as a form box holds it, or null for one a box can't (a list, a dict). */
export function asText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  return null;
}

/** The knowledge base a call names (kb=, or the first argument of kb_info, syncs and files), '' when none. */
function kbNamed(action: Action): string {
  const named = asText(action.kwargs?.kb);
  if (named) return named;
  const takesKbFirst = !FILE_COMMANDS.has(action.command ?? "");
  return takesKbFirst ? (asText(action.args?.[0]) ?? "") : "";
}

function filesOptions(action: Action): Record<string, string> | null {
  const kwargs = action.kwargs ?? {};
  if (action.command === "files") {
    return { state: asText(kwargs.status) ?? "", search: asText(kwargs.match) ?? "" };
  }
  const path = asText(action.args?.[0]);
  if (!path) return null;
  const question = action.command === "search_file" ? (asText(action.args?.[1]) ?? "") : "";
  return { file: path, ask: question };
}

/**
 * Where a call goes on `name`'s page: kb_info() -> Overview, syncs() -> Syncs, files(status='failed') -> Files
 * with that chip, file('policies/a.pdf') -> Files with the file open, search_file(path, question) -> the same with the
 * question asked; null for a call about another knowledge base or a command with no place here.
 */
export function kbPageForAction(name: string, action: Action): string | null {
  const kb = kbNamed(action);
  const isAboutIt = kb === "" || kb === name;
  if (!isAboutIt || !action.command || action.cli) return null;
  if (action.command === "kb_info") return kbPage(name);
  if (action.command === "syncs") return kbPage(name, "syncs");
  const isFilesCall = action.command === "files" || FILE_COMMANDS.has(action.command);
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

/** One way to order the file list. */
export interface FileSort {
  key: string;
  label: string;
}

export const FILE_SORTS: FileSort[] = [
  { key: "", label: "Problems first" },
  { key: "name", label: "Name" },
  { key: "changed", label: "Changed in S3" },
  { key: "size", label: "Size" },
];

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

/**
 * The S3 browser's search language, read in the page for what's listed; the server reads the same language for a
 * search below a folder or across a bucket (s3/analysis/name_query.py), so both find the same names.
 *
 * Terms are separated by spaces and an entry must meet every one: `report` (the name holds it), `"q3 report"` (the
 * phrase), `part-0*` (a pattern for the whole name), `/part-\d{4}/` (a regular expression), `.csv` or `ext:csv` (a
 * type; several: any of them), `is:file` / `is:folder`, `>100MB` / `<=1KB` (a file's size), `newer:7d` /
 * `older:30d` / `after:2026-01-01` / `before:2026-01-01` (when it changed), `class:glacier` / `is:archived` (how it's
 * stored; several: any of them), `in:2026/` (its folder holds the text), and `-` before a term to leave out what it
 * finds. A term that can't be read is a problem: it finds everything and says what's wrong.
 *
 * Folders are found by what they hold too: `has:newer:4h` (a file in it fits), `only:older:30d` (every file does),
 * `files:>100` (how many), and beside `is:folder` a date is its newest file's and a size what its files add up to.
 * S3 keeps none of that for a folder, so only the server can answer such a search (isAboutFolders).
 */

import type { BrowsedEntry } from "../api/types";
import { humanSize } from "./progress";

export type TermKind =
  | "word"
  | "phrase"
  | "pattern"
  | "regex"
  | "type"
  | "show"
  | "size"
  | "date"
  | "storage"
  | "folder"
  | "has"
  | "only"
  | "files"
  | "problem";
export type Compare = ">" | ">=" | "<" | "<=" | "=";

export interface QueryTerm {
  /** As typed, '-' included: what the box holds and a chip's ✕ takes out. */
  raw: string;
  kind: TermKind;
  /** The text it looks for (lowercased), a type, 'file' / 'folder', a storage class or the time as typed ('7d'). */
  text: string;
  negated: boolean;
  regex?: RegExp;
  /** Bytes for a size, milliseconds since 1970 for a date, how many files for files:. */
  amount?: number;
  /** What has: and only: ask of a folder's files. */
  held?: QueryTerm;
  compare?: Compare;
  problem?: string;
}

const SEPARATORS = new Set([" ", "\t", "\n", ","]);
const SAME_TYPE: Record<string, string> = { jpeg: "jpg", yml: "yaml", tif: "tiff", htm: "html" };
const UNIT_BYTES: Record<string, number> = { "": 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4, p: 1024 ** 5 };
const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 7 * 86400,
  mo: 30 * 86400,
  y: 365 * 86400,
};
const UNIT_WORDS: Record<string, string> = {
  s: "second",
  m: "minute",
  h: "hour",
  d: "day",
  w: "week",
  mo: "month",
  y: "year",
};
const DAYS_BACK: Record<string, number> = { today: 0, yesterday: 1 };
const FILE_WORDS = new Set(["file", "files"]);
const FOLDER_WORDS = new Set(["folder", "folders", "dir", "dirs", "directory"]);
const ARCHIVED_WORDS = new Set(["archived", "archive"]);
const STORAGE_ALIASES: Record<string, string> = {
  ia: "STANDARD_IA",
  deep: "DEEP_ARCHIVE",
  ir: "GLACIER_IR",
  rr: "REDUCED_REDUNDANCY",
};
const NEWER_PREFIXES = new Set(["newer", "after", "since"]);
const OLDER_PREFIXES = new Set(["older", "before"]);
const EITHER_KINDS: TermKind[] = ["type", "storage"];
const CONTENTS_KINDS: TermKind[] = ["has", "only"];
const FILE_KINDS: TermKind[] = ["word", "phrase", "pattern", "regex", "type", "size", "date", "storage"];
const DAY_MS = 86_400_000;

const TYPE_WORD = /^(?:\*?\.|(?:ext|type):\.?)(\w[\w+-]*(?:\.[\w+-]+)*)$/;
const SIZE = /^(?:size:)?(>=|<=|>|<)(\d+(?:\.\d+)?)([kmgtp]?)(?:i?b)?$/;
const DATE_TERM = /^(newer|older|after|before|since|changed|modified):(.*)$/;
const DURATION = /^(\d+(?:\.\d+)?)(mo|[smhdwy])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_AND_TIME = /^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(?::\d{2})?z?$/;
const CONTENTS_TERM = /^(has|only):(.*)$/is;
const CONTENTS_PREFIX = /^(?:has|only):-?/i;
const FILES_TERM = /^files:(>=|<=|>|<|=)?(\d+)$/;
const PATTERN_CHARS = /[*?[]/;

function escapeForRegExp(text: string): string {
  return text.replace(/[.+^${}()|\\]/g, "\\$&");
}

/** A shell pattern ('part-0*', 'f?.txt', '[ab]*') as a RegExp over a whole name. */
export function patternRegExp(pattern: string): RegExp {
  let source = "";
  for (const char of pattern) {
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else if (char === "[" || char === "]") source += char;
    else source += escapeForRegExp(char);
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return new RegExp(`^${escapeForRegExp(pattern)}$`);
  }
}

function tokenEnd(text: string, start: number): number {
  const body = start + (CONTENTS_PREFIX.exec(text.slice(start))?.[0].length ?? 0);
  if (text[body] === '"') {
    const closing = text.indexOf('"', body + 1);
    return closing < 0 ? text.length : closing + 1;
  }
  if (text[body] === "/") {
    for (let position = body + 1; position < text.length; position += 1) {
      const isClosing = text[position] === "/" && text[position - 1] !== "\\";
      const isLast = position + 1 === text.length || SEPARATORS.has(text[position + 1] ?? "");
      if (isClosing && isLast) return position + 1;
    }
  }
  let position = body;
  while (position < text.length && !SEPARATORS.has(text[position] ?? "")) position += 1;
  return position;
}

/**
 * 'report "q3 sales" /a b/ .csv' -> ['report', '"q3 sales"', '/a b/', '.csv']: spaces and commas separate terms,
 * except inside a quoted phrase or a regular expression between slashes (each may have '-', has: or only: before it).
 */
export function splitTerms(text: string): string[] {
  const tokens: string[] = [];
  let position = 0;
  while (position < text.length) {
    if (SEPARATORS.has(text[position] ?? "")) {
      position += 1;
      continue;
    }
    const body = text[position] === "-" && position + 1 < text.length ? position + 1 : position;
    const end = tokenEnd(text, body);
    tokens.push(text.slice(position, end));
    position = end;
  }
  return tokens;
}

/** A file type asked for ('.csv', '*.csv', 'ext:csv' -> 'csv'), or ''. */
export function typeWord(word: string): string {
  const found = TYPE_WORD.exec(word)?.[1] ?? "";
  return SAME_TYPE[found] ?? found;
}

function dayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** A day's start or a day and time ('2026-01-01t14:00'), in UTC, as a moment; null for anything else. */
function writtenMoment(value: string): number | null {
  if (!DAY.test(value) && !DAY_AND_TIME.test(value)) return null;
  const time = DAY.test(value) ? `${value}T00:00:00Z` : `${value.toUpperCase().replace(/Z$/, "")}Z`;
  const moment = Date.parse(time);
  return Number.isNaN(moment) ? null : moment;
}

/** '7d' -> 7 days before now, '2026-01-01' -> that day's start (UTC), 'today' -> its start; else null. */
function momentOf(value: string, now: number): number | null {
  const duration = DURATION.exec(value);
  if (duration) return now - Number(duration[1]) * (UNIT_SECONDS[duration[2] ?? ""] ?? 0) * 1000;
  const back = DAYS_BACK[value];
  if (back !== undefined) return dayStart(now) - back * DAY_MS;
  return writtenMoment(value);
}

function dateCompare(prefix: string, value: string): Compare {
  if (NEWER_PREFIXES.has(prefix)) return ">=";
  if (OLDER_PREFIXES.has(prefix)) return "<";
  const isAge = DURATION.test(value.replace(/^[<>]/, ""));
  const isLess = value.startsWith("<");
  return isLess === isAge ? ">=" : "<";
}

function term(raw: string, kind: TermKind, text: string, negated: boolean): QueryTerm {
  return { raw, kind, text, negated };
}

function dateTerm(raw: string, negated: boolean, body: string, now: number): QueryTerm | null {
  const found = DATE_TERM.exec(body);
  if (!found) return null;
  const [, prefix = "", value = ""] = found;
  const plain = value.replace(/^[<>=]+/, "");
  const moment = momentOf(plain, now);
  if (moment === null) {
    return { ...term(raw, "problem", value, false), problem: `'${value}' isn't a time: try 7d, 12h or 2026-01-01` };
  }
  return { ...term(raw, "date", plain, negated), amount: moment, compare: dateCompare(prefix, value) };
}

function regexTerm(raw: string, negated: boolean, body: string): QueryTerm {
  try {
    return { ...term(raw, "regex", body, negated), regex: new RegExp(body.slice(1, -1), "i") };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const why = message.replace(/^Invalid regular expression: \/.*\/[a-z]*: /, "");
    return { ...term(raw, "problem", body, false), problem: `not a regular expression: ${why}` };
  }
}

/** has:... and only:..., each holding what it asks of a folder's files; null for anything else. */
function contentsTerm(raw: string, negated: boolean, body: string, now: number): QueryTerm | null {
  const found = CONTENTS_TERM.exec(body);
  if (!found) return null;
  const kind = (found[1] ?? "").toLowerCase() as "has" | "only";
  const text = found[2] ?? "";
  const held = text ? readTerm(text, now) : null;
  if (held?.kind === "problem") return { ...held, raw };
  if (!held || !FILE_KINDS.includes(held.kind)) {
    const problem = `${kind}: takes a term about files: ${kind}:.csv or ${kind}:newer:4h`;
    return { ...term(raw, "problem", text, false), problem };
  }
  return { ...term(raw, kind, text, negated), held };
}

function filesTerm(raw: string, negated: boolean, lower: string): QueryTerm | null {
  if (!lower.startsWith("files:")) return null;
  const found = FILES_TERM.exec(lower);
  if (!found) return { ...term(raw, "problem", lower, false), problem: "files: takes a number: files:>100 or files:0" };
  const compare = (found[1] ?? "=") as Compare;
  return { ...term(raw, "files", found[2] ?? "", negated), amount: Number(found[2]), compare };
}

function namedTerm(raw: string, negated: boolean, lower: string): QueryTerm | null {
  if (lower.startsWith("is:")) {
    const word = lower.slice(3);
    if (FILE_WORDS.has(word)) return term(raw, "show", "file", negated);
    if (FOLDER_WORDS.has(word)) return term(raw, "show", "folder", negated);
    if (ARCHIVED_WORDS.has(word)) return term(raw, "storage", "archived", negated);
    return { ...term(raw, "problem", word, false), problem: "is: takes file, folder or archived" };
  }
  if (lower.startsWith("class:") || lower.startsWith("storage:")) {
    const wanted = lower.slice(lower.indexOf(":") + 1).replaceAll("-", "_");
    return term(raw, "storage", STORAGE_ALIASES[wanted] ?? wanted.toUpperCase(), negated);
  }
  if (lower.startsWith("in:") || lower.startsWith("path:")) {
    return term(raw, "folder", lower.slice(lower.indexOf(":") + 1), negated);
  }
  const type = typeWord(lower);
  return type ? term(raw, "type", type, negated) : null;
}

/** One term as typed -> what it asks for; null for a lone '-' or empty quotes. */
export function readTerm(raw: string, now: number): QueryTerm | null {
  const negated = raw.startsWith("-") && raw.length > 1;
  const body = negated ? raw.slice(1) : raw;
  if (body.startsWith('"')) {
    const phrase = body.replace(/^"|"$/g, "").toLowerCase();
    return phrase ? term(raw, "phrase", phrase, negated) : null;
  }
  if (body.length > 2 && body.startsWith("/") && body.endsWith("/")) return regexTerm(raw, negated, body);
  const lower = body.toLowerCase();
  const aboutContents = contentsTerm(raw, negated, body, now) ?? filesTerm(raw, negated, lower);
  if (aboutContents) return aboutContents;
  const size = SIZE.exec(lower);
  if (size) {
    const [, compare = ">", number = "0", unit = ""] = size;
    const amount = Number(number) * (UNIT_BYTES[unit] ?? 1);
    return { ...term(raw, "size", `${number}${unit}`, negated), amount, compare: compare as Compare };
  }
  const named = namedTerm(raw, negated, lower) ?? dateTerm(raw, negated, lower, now);
  if (named) return named;
  if (PATTERN_CHARS.test(lower)) return { ...term(raw, "pattern", lower, negated), regex: patternRegExp(lower) };
  return lower === "-" ? null : term(raw, "word", lower, negated);
}

/** A search box's text -> its terms, its times counted back from `now`. */
export function parseQuery(text: string, now: number = Date.now()): QueryTerm[] {
  const terms: QueryTerm[] = [];
  for (const raw of splitTerms(text)) {
    const read = readTerm(raw, now);
    if (read) terms.push(read);
  }
  return terms;
}

/** Whether the terms ask for anything (problems don't). */
export function isAsking(terms: QueryTerm[]): boolean {
  return terms.some((each) => each.kind !== "problem");
}

/**
 * Whether the terms ask for folders by what they hold, which takes reading every file below them: has:, only: or
 * files:, or is:folder beside a date, a size, a type or a storage class.
 */
export function isAboutFolders(terms: QueryTerm[]): boolean {
  if (terms.some((each) => CONTENTS_KINDS.includes(each.kind) || each.kind === "files")) return true;
  const wantsFolders = terms.some((each) => each.kind === "show" && (each.text === "folder") !== each.negated);
  return wantsFolders && terms.some((each) => each.kind === "date" || each.kind === "size" || isEither(each));
}

/** A type or storage class asked for, any one of which will do. */
function isEither(each: QueryTerm): boolean {
  return EITHER_KINDS.includes(each.kind) && !each.negated;
}

function compared(left: number, compare: Compare | undefined, right: number): boolean {
  if (compare === ">") return left > right;
  if (compare === ">=") return left >= right;
  if (compare === "<") return left < right;
  if (compare === "=") return left === right;
  return left <= right;
}

/** 'raw/2026/a.csv' -> 'raw/2026/', 'raw/2026/' -> 'raw/', 'a.csv' -> ''. */
function folderOf(key: string): string {
  const bare = key.replace(/\/$/, "");
  const cut = bare.lastIndexOf("/");
  return cut < 0 ? "" : bare.slice(0, cut + 1);
}

function holds(each: QueryTerm, entry: BrowsedEntry): boolean {
  const isFile = entry.kind === "file";
  switch (each.kind) {
    case "word":
    case "phrase":
      return entry.name.toLowerCase().includes(each.text);
    case "pattern":
      return each.regex?.test(entry.name.toLowerCase()) ?? false;
    case "regex":
      return each.regex?.test(entry.name) ?? false;
    case "type":
      return isFile && entry.types.includes(each.text);
    case "show":
      return isFile === (each.text === "file");
    case "size":
      return entry.size !== null && compared(entry.size, each.compare, each.amount ?? 0);
    case "date":
      return entry.modified !== null && compared(Date.parse(entry.modified), each.compare, each.amount ?? 0);
    case "storage":
      if (!isFile) return false;
      return each.text === "archived"
        ? entry.archived
        : (entry.storage_class || "STANDARD").toUpperCase() === each.text;
    case "folder":
      return folderOf(entry.key).toLowerCase().includes(each.text);
    case "files":
      return typeof entry.files === "number" && compared(entry.files, each.compare, each.amount ?? 0);
    default:
      return true;
  }
}

/** Whether a folder the server found by what it holds meets the terms about the folder itself. */
function folderMatches(entry: BrowsedEntry, terms: QueryTerm[]): boolean {
  if (typeof entry.files !== "number") return false;
  return terms.every((each) => {
    const isJudgedByServer = isEither(each) || CONTENTS_KINDS.includes(each.kind);
    return isJudgedByServer || each.kind === "problem" || holds(each, entry) !== each.negated;
  });
}

/**
 * Whether an entry meets every term (types and storage classes asked for: any one of them). In a search about folders
 * only a folder the server read counts, and what its files must be was judged there.
 */
export function matchesQuery(entry: BrowsedEntry, terms: QueryTerm[]): boolean {
  if (isAboutFolders(terms)) return folderMatches(entry, terms);
  for (const kind of EITHER_KINDS) {
    const wanted = terms.filter((each) => each.kind === kind && !each.negated);
    if (wanted.length && !wanted.some((each) => holds(each, entry))) return false;
  }
  return terms.every((each) => {
    if (each.kind === "problem" || isEither(each)) return true;
    return holds(each, entry) !== each.negated;
  });
}

/** The words a name is matched by and can be marked for: plain words and phrases, not left out. */
export function markedWords(terms: QueryTerm[]): string[] {
  return terms
    .filter((each) => (each.kind === "word" || each.kind === "phrase") && !each.negated)
    .map((each) => each.text);
}

function timeWords(text: string): string {
  const duration = DURATION.exec(text);
  if (!duration) return text;
  const amount = Number(duration[1]);
  const unit = UNIT_WORDS[duration[2] ?? ""] ?? "";
  return amount === 1 ? `the last ${unit}` : `the last ${amount} ${unit}s`;
}

function dayWords(text: string): string {
  const moment = text in DAYS_BACK ? null : writtenMoment(text);
  if (moment === null) return text;
  const day = new Date(moment).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return DAY.test(text) ? day : `${day}, ${new Date(moment).toISOString().slice(11, 16)} UTC`;
}

function dateWords(each: QueryTerm): string {
  const isAge = DURATION.test(each.text);
  if (each.compare === ">=")
    return isAge ? `changed in ${timeWords(each.text)}` : `changed since ${dayWords(each.text)}`;
  if (isAge) return `changed over ${timeWords(each.text).replace(/^the last /, "")} ago`;
  return `changed before ${dayWords(each.text)}`;
}

const SIZE_WORDS: Record<Compare, string> = {
  ">": "larger than",
  ">=": "at least",
  "<": "smaller than",
  "<=": "at most",
  "=": "exactly",
};
const COUNT_WORDS: Record<Compare, string> = { ...SIZE_WORDS, ">": "over", "<": "under" };

/** What a file is, for has: and only: 'a .csv file' -> 'is .csv', 'changed in the last 4 hours', '-tmp' -> "isn't ...". */
function heldWords(held: QueryTerm): string {
  const words = plainWords(held);
  const named: Partial<Record<TermKind, string>> = {
    type: `is .${held.text}`,
    size: `is ${words}`,
    storage: `is ${words}`,
    word: words.replace(/^name has/, "has a name with"),
    phrase: words.replace(/^name has/, "has a name with"),
    pattern: words.replace(/^name like/, "has a name like"),
    regex: words.replace(/^name matches/, "has a name matching"),
  };
  const said = named[held.kind] ?? words;
  return held.negated ? `isn't one that ${said}` : said;
}

function filesWords(each: QueryTerm): string {
  const amount = each.amount ?? 0;
  if (amount === 0 && each.compare === "=") return "empty folders";
  return `holds ${COUNT_WORDS[each.compare ?? "="]} ${amount.toLocaleString("en-US")} file${amount === 1 ? "" : "s"}`;
}

function plainWords(each: QueryTerm): string {
  switch (each.kind) {
    case "word":
    case "phrase":
      return `name has “${each.text}”`;
    case "pattern":
      return `name like ${each.text}`;
    case "regex":
      return `name matches ${each.text}`;
    case "type":
      return `.${each.text} files`;
    case "show":
      return each.text === "file" ? "files only" : "folders only";
    case "size":
      return `${SIZE_WORDS[each.compare ?? ">"]} ${humanSize(each.amount ?? 0)}`;
    case "date":
      return dateWords(each);
    case "storage":
      return each.text === "archived" ? "archived (needs a restore)" : `stored as ${each.text}`;
    case "folder":
      return `folder has “${each.text}”`;
    case "has":
      return each.held ? `holds a file that ${heldWords(each.held)}` : each.raw;
    case "only":
      return each.held ? `every file in it ${heldWords(each.held)}` : each.raw;
    case "files":
      return filesWords(each);
    default:
      return each.problem ?? each.raw;
  }
}

/** What a term asks for in words, as its chip says it: 'larger than 100.0 MB', 'not: name has “tmp”'. */
export function termWords(each: QueryTerm): string {
  const words = plainWords(each);
  return each.negated ? `not: ${words}` : words;
}

/** The kinds a search can hold one of at a time: a newer pick replaces the term already there. */
export type TermGroup = "show" | "size" | "date";

function groupOf(each: QueryTerm): TermGroup | null {
  if (each.negated) return null;
  if (each.kind === "show" || each.kind === "size" || each.kind === "date") return each.kind;
  return null;
}

/** The search's text without one of its terms (a chip's ✕). */
export function withoutTerm(text: string, raw: string): string {
  const tokens = splitTerms(text);
  const at = tokens.indexOf(raw);
  if (at >= 0) tokens.splice(at, 1);
  return tokens.join(" ");
}

/**
 * The search's text with a filter picked: `raw` in place of any term of its group ('newer:7d' replaces
 * 'newer:24h'), or with no `raw` that group taken out ('Any size').
 */
export function withPick(text: string, group: TermGroup, raw = "", now: number = Date.now()): string {
  const kept = splitTerms(text).filter((token) => {
    const read = readTerm(token, now);
    return !read || groupOf(read) !== group;
  });
  return (raw ? [...kept, raw] : kept).join(" ");
}

/** The term of a group the search holds now, as typed, or ''. */
export function pickedIn(text: string, group: TermGroup, now: number = Date.now()): string {
  return parseQuery(text, now).find((each) => groupOf(each) === group)?.raw ?? "";
}

/** The search's text with one term turned on or off: a type ('.csv') or a storage class, which can be several. */
export function toggleTerm(text: string, raw: string, now: number = Date.now()): string {
  const wanted = readTerm(raw, now);
  const tokens = splitTerms(text);
  const isSame = (token: string) => {
    const read = readTerm(token, now);
    return Boolean(read && wanted && !read.negated && read.kind === wanted.kind && read.text === wanted.text);
  };
  const kept = tokens.filter((token) => !isSame(token));
  return (kept.length === tokens.length ? [...tokens, raw] : kept).join(" ");
}

/** Whether the search asks for a type or storage class (a filter's choice is on). */
export function isTermOn(text: string, raw: string, now: number = Date.now()): boolean {
  const wanted = readTerm(raw, now);
  return parseQuery(text, now).some(
    (each) => wanted !== null && !each.negated && each.kind === wanted.kind && each.text === wanted.text,
  );
}

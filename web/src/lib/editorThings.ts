/**
 * What the code editor can have open besides Lambda functions, and how each is named in its address: a function by its
 * name (or ARN), a state machine as '@machine:<name>' and a bucket as '@s3:<bucket>', whose files are the ones opened.
 * '@' is in no function's name, and none of them holds a '/', so a tab stays '<thing>/<path>'. A definition or an S3
 * file is given as the page a package is (CodePage), so the editor draws them all alike; their text is here in the
 * browser, so a search of it is too (searchTexts). Pure, so Vitest checks it.
 */

import type { CodeMatch, CodePage, LineMark, PageFile, SearchPage } from "../api/code";
import type { DefinitionPage } from "../api/stepfunctions";
import { browseRoute } from "./folder";
import { DEFINITION_TAB, machinePage } from "./machinePage";
import { CODE_TAB, functionPage } from "./pages";
import { isGzipped, previewKind, typeOfName } from "./preview";
import { humanSize } from "./progress";

export type ThingKind = "function" | "machine" | "bucket";

const MACHINE_MARK = "@machine:";
const BUCKET_MARK = "@s3:";
export const DEFINITION_FILE = "definition.asl.json";

/** What each kind is called beside its name, and its service's icon. */
export const KIND_WORDS: Record<ThingKind, { label: string; icon: string }> = {
  function: { label: "Lambda", icon: "lambda" },
  machine: { label: "State machine", icon: "stepfunctions" },
  bucket: { label: "S3", icon: "s3" },
};

export function thingKind(of: string): ThingKind {
  if (of.startsWith(MACHINE_MARK)) return "machine";
  return of.startsWith(BUCKET_MARK) ? "bucket" : "function";
}

export function isFunctionThing(of: string): boolean {
  return of !== "" && thingKind(of) === "function";
}

export function machineThing(name: string): string {
  return MACHINE_MARK + name;
}

export function bucketThing(bucket: string): string {
  return BUCKET_MARK + bucket;
}

/** The name without the mark that says what it is. */
export function thingName(of: string): string {
  if (of.startsWith(MACHINE_MARK)) return of.slice(MACHINE_MARK.length);
  return of.startsWith(BUCKET_MARK) ? of.slice(BUCKET_MARK.length) : of;
}

const S3_ADDRESS = /^s3:\/\/([^/]+)\/(.+)$/;

/** Where an S3 file is in the editor: its bucket, and its key as the path. */
export function placeOfUri(uri: string): { of: string; file: string } {
  const [, bucket = "", key = ""] = S3_ADDRESS.exec(uri) ?? [];
  return { of: bucketThing(bucket), file: key };
}

export function uriOf(of: string, file: string): string {
  return `s3://${thingName(of)}/${file}`;
}

/** What the editor's address is told to open an S3 file. */
export function openingUri(uri: string): Record<string, string> {
  const { of, file } = placeOfUri(uri);
  return { with: of, fn: of, file };
}

/** Where a definition is read from. */
export function definitionAddress(of: string): string {
  return `api/stepfunctions/definition/${encodeURIComponent(thingName(of))}`;
}

const TEXT_PREVIEWS = new Set(["table", "json", "jsonl", "text"]);
const READ_AS_TEXT = new Set(["svg", "asl", "hcl", "tf", "tfvars", "lock", "gitignore", "graphql", "proto", "ipynb"]);

/** Whether an S3 file's name says it's text, which the editor shows; what isn't stays the S3 browser's. */
export function isTextFile(name: string): boolean {
  const type = typeOfName(name);
  return TEXT_PREVIEWS.has(previewKind(type, name)) || READ_AS_TEXT.has(type);
}

/** The page the thing's own details are on, with `file` shown when it's an S3 one. */
export function thingPage(of: string, file = ""): string {
  const name = thingName(of);
  if (thingKind(of) === "machine") return machinePage(name, DEFINITION_TAB);
  if (thingKind(of) === "bucket") return browseRoute(folderAndFile(name, file));
  return functionPage(name, CODE_TAB);
}

function folderAndFile(bucket: string, file: string): { uri: string; file: string } {
  const folder = file.slice(0, file.lastIndexOf("/") + 1);
  return { uri: `s3://${bucket}/${folder}`, file: file ? `s3://${bucket}/${file}` : "" };
}

/** An S3 file's text as it was read: the first part when `isCut`, null when it isn't text. */
export interface S3Text {
  text: string | null;
  size: number;
  isCut: boolean;
  /** How much a cut file's text holds. */
  read: number;
}

const NOT_TEXT = "\u0000";

/** What was read of a file: a character no text holds means it isn't one. */
export function asS3Text(text: string, size: number, isCut: boolean): S3Text {
  return { text: text.includes(NOT_TEXT) ? null : text, size, isCut, read: text.length };
}

/** What to say over a file that isn't shown whole; '' when it is. */
export function cutNote(file: string, { isCut, read, size }: S3Text): string {
  if (!isCut) return "";
  const whole = isGzipped(file) ? "" : ` of ${humanSize(size)}`;
  return `Only the first ${humanSize(read)}${whole} is shown, and searched.`;
}

function pageOf(of: string, files: PageFile[], file: string | null, source: string | null, note: string | null) {
  const { label } = KIND_WORDS[thingKind(of)];
  const page: CodePage = {
    function: { name: thingName(of), runtime: label, handler: null, layers: [], package_type: label },
    size: 0,
    unzipped: 0,
    layer_size: 0,
    files,
    handler_file: file,
    file,
    source,
    truncated: false,
    source_limit: 0,
    note,
    handler_missing: false,
    too_big: false,
    findings: [],
    layout: null,
  };
  return page;
}

/** A state machine's definition as the editor's page: one file. */
export function machineCode(of: string, { text }: DefinitionPage): CodePage {
  const files: PageFile[] = [{ path: DEFINITION_FILE, size: new Blob([text]).size, kind: "own" }];
  return pageOf(of, files, DEFINITION_FILE, text, text ? null : "Its definition is empty.");
}

/** The lines of a definition that run a Lambda function, for the gutter and the list of lines worth a look. */
export function machineMarks({ calls }: DefinitionPage): LineMark[] {
  return calls.map(({ line, state, function: name }) => ({
    file: DEFINITION_FILE,
    line,
    kind: "aws",
    label: `Runs ${name}`,
    detail: `${state} runs the Lambda function ${name}.`,
  }));
}

/** The size of a file that hasn't been read yet, which the tree leaves out. */
export const UNKNOWN_SIZE = -1;

/** A bucket's files that are open, for the side's tree, with the size of the ones that have been read. */
export function bucketPage(of: string, files: string[], sizeOf: (file: string) => number): CodePage {
  const listed = files.map((path): PageFile => ({ path, size: sizeOf(path), kind: "own" }));
  return pageOf(of, listed, null, null, null);
}

const NOT_TEXT_NOTE = "This file isn't text. Its page in S3 can show or download it.";

/** One S3 file as the editor's page, once its text is read. */
export function s3Page(of: string, file: string, { text, size }: S3Text): CodePage {
  return pageOf(of, [{ path: file, size, kind: "own" }], file, text, text === null ? NOT_TEXT_NOTE : null);
}

const CONTEXT_LINES = 1;
const MOST_MATCHES = 200;

function patternOf(query: string, isRegex: boolean, matchCase: boolean): RegExp | string {
  const source = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp(source, matchCase ? "gm" : "gim");
  } catch (problem) {
    return `That isn't a regular expression: ${problem instanceof Error ? problem.message : String(problem)}`;
  }
}

function matchesIn(file: string, text: string, pattern: RegExp): CodeMatch[] {
  const lines = text.split("\n");
  return lines.flatMap((shown, index) => {
    pattern.lastIndex = 0;
    if (!pattern.test(shown)) return [];
    const first = Math.max(0, index - CONTEXT_LINES);
    const context = lines
      .slice(first, index + CONTEXT_LINES + 1)
      .map((each, at): [number, string] => [first + at + 1, each]);
    return [{ file, line: index + 1, text: shown, context, end_line: index + 1, within: "" }];
  });
}

/** The lines of some texts that hold the search, as the server finds them in a function's code. */
export function searchTexts(
  texts: { file: string; text: string }[],
  query: string,
  { isRegex = false, matchCase = false } = {},
): SearchPage {
  const pattern = patternOf(query, isRegex, matchCase);
  const isSearch = pattern instanceof RegExp;
  const matches = isSearch ? texts.flatMap(({ file, text }) => matchesIn(file, text, pattern)) : [];
  return {
    pattern: query,
    regex: isRegex,
    match_case: matchCase,
    matches: matches.slice(0, MOST_MATCHES),
    total: matches.length,
    files_matched: new Set(matches.map(({ file }) => file)).size,
    files_searched: texts.length,
    skipped: [],
    did_you_mean: [],
    note: isSearch ? null : pattern,
  };
}

/** An s3:// path as it's typed: the folder to list, and the start of the name wanted in it; null for another text. */
export function readS3Typed(text: string): { folder: string; name: string } | null {
  const path = /^s3:\/\/(.*)$/.exec(text.trim())?.[1];
  if (path === undefined) return null;
  const cut = path.lastIndexOf("/") + 1;
  return { folder: cut ? `s3://${path.slice(0, cut)}` : "", name: path.slice(cut) };
}

/** The functions a definition's lines run, each once per line, for what's written at the line's end. */
export interface LineLink {
  line: number;
  label: string;
  /** What it opens. */
  of: string;
}

export function definitionLinks({ calls }: DefinitionPage): LineLink[] {
  return calls.map(({ line, function: name, ref }) => ({ line, label: `Open ${name}`, of: ref }));
}

const MACHINE_ARN = /arn:aws[a-z-]*:states:[^:]*:\d*:stateMachine:([\w-]+)/;

/** The state machine's name in an ARN or a console link, else the text. */
export function machineAsked(text: string): string {
  return MACHINE_ARN.exec(decodeURIComponent(text.replace(/%(?![0-9a-f]{2})/gi, "%25")))?.[1] ?? text.trim();
}

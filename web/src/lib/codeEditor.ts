/**
 * What the Code tab's editor works out without asking the server: which of the package's files a Go to box finds
 * ('pars', 'parse.py:12', ':40'), the files open as tabs, and the lines worth marking in the file shown (from
 * .../code/marks). Pure, so Vitest checks it.
 */

import type { LineMark, PageFile } from "../api/code";

export const MOST_TABS = 8;
export const MOST_FOUND = 12;

const LINE_SUFFIX = /^(.*?):(\d+)$/;
const OWN_FIRST = 0;
const BY_NAME_START = 0;
const BY_NAME = 1;
const BY_PATH = 2;
const BY_LETTERS = 3;

/** What a Go to box asks for: the text to find a file by, and the line to open it on (0 for none). */
export interface GoTo {
  query: string;
  line: number;
}

/** Reads 'parse.py:12' as the file 'parse.py' on line 12, ':40' as line 40 of the file shown, else just a file. */
export function readGoTo(text: string): GoTo {
  const trimmed = text.trim();
  const parts = LINE_SUFFIX.exec(trimmed);
  if (!parts) return { query: trimmed, line: 0 };
  return { query: (parts[1] ?? "").trim(), line: Number(parts[2]) };
}

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

function holdsInOrder(text: string, letters: string): boolean {
  let at = 0;
  for (const letter of letters) {
    at = text.indexOf(letter, at);
    if (at < 0) return false;
    at += 1;
  }
  return true;
}

/** How well a path answers a query, lower is better: its name starts with it, holds it, its path holds it, or
 * holds its letters in order; -1 when it doesn't match. */
export function fileScore(path: string, query: string): number {
  const wanted = query.toLowerCase();
  const name = baseName(path).toLowerCase();
  const lowered = path.toLowerCase();
  if (!wanted) return BY_NAME;
  if (name.startsWith(wanted)) return BY_NAME_START;
  if (name.includes(wanted)) return BY_NAME;
  if (lowered.includes(wanted)) return BY_PATH;
  if (holdsInOrder(lowered, wanted)) return BY_LETTERS;
  return -1;
}

function kindRank(file: PageFile): number {
  return file.kind === "own" ? OWN_FIRST : 1;
}

/** The files a Go to box's text finds, best first: by how well they match, then its own code before libraries,
 * then the shorter path; secrets files are left out, since their text is never shown. */
export function findFiles<T extends PageFile>(files: T[], query: string, most = MOST_FOUND): T[] {
  const scored = files
    .filter((file) => file.kind !== "secret")
    .map((file) => ({ file, score: fileScore(file.path, query) }))
    .filter((each) => each.score >= 0);
  scored.sort(
    (one, other) =>
      one.score - other.score ||
      kindRank(one.file) - kindRank(other.file) ||
      one.file.path.length - other.file.path.length ||
      one.file.path.localeCompare(other.file.path),
  );
  return scored.slice(0, most).map((each) => each.file);
}

/** The tabs with `file` open: added at the end when it isn't, the oldest other one dropped past `most`. */
export function withTab(tabs: string[], file: string, most = MOST_TABS): string[] {
  if (!file || tabs.includes(file)) return tabs;
  const added = [...tabs, file];
  return added.length > most ? added.slice(added.length - most) : added;
}

/** The tabs without `file`, and the one to show instead when it was the one shown: its neighbour, or none. */
export function withoutTab(tabs: string[], file: string, shown: string): { tabs: string[]; shown: string } {
  const at = tabs.indexOf(file);
  if (at < 0) return { tabs, shown };
  const left = tabs.filter((tab) => tab !== file);
  if (file !== shown) return { tabs: left, shown };
  return { tabs: left, shown: left[Math.min(at, left.length - 1)] ?? "" };
}

/** The marks on one file's lines, in line order. */
export function marksIn(marks: LineMark[], file: string): LineMark[] {
  return marks.filter((mark) => mark.file === file).sort((one, other) => one.line - other.line);
}

/** The files with a warning on one of their lines, for the dot the tree puts beside them. */
export function filesWarned(marks: LineMark[]): Set<string> {
  return new Set(marks.filter((mark) => mark.kind === "warn").map((mark) => mark.file));
}

/** How many marks of each kind a file has: AWS calls, warnings and notes. */
export function markCounts(marks: LineMark[]): { aws: number; warn: number; info: number } {
  const counts = { aws: 0, warn: 0, info: 0 };
  for (const mark of marks) counts[mark.kind] += 1;
  return counts;
}

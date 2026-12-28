/**
 * Asking the agent about lines of code, the pure side: the lines picked and how they're named ('etl.py:19-23', which
 * goes with a question and comes back on its answer), the line numbers an answer names, the lines that failed by the
 * tracebacks in the logs, and what a suggested change takes out and puts in. Nothing here applies a change.
 */

import type { AgentTurn, CodeChange } from "../api/agent";
import type { PageCause } from "../api/errors";
import type { PageFocus } from "./askFocus";
import { isMention, type MentionedFile, mentionParts } from "./mentions";

/** Some lines of one file, from 1, both ends included. */
export interface CodeLines {
  file: string;
  first: number;
  last: number;
}

export interface LineRange {
  first: number;
  last: number;
}

const PLACE = /^(.+):(\d+)(?:-(\d+))?$/;
const LINE_NAMED = /\blines?\s+(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/gi;
const PLACE_KEY = "lines";
const FILE_KEYS = new Set(["file", "line", PLACE_KEY]);

/** The questions offered about lines picked: what the bar's button says, and what it asks. */
export const QUICK_QUESTIONS = [
  { label: "Explain", question: "Explain this" },
  { label: "Why does this fail?", question: "Why does this fail?" },
  { label: "Make faster", question: "Make this faster" },
] as const;

/** 'src/etl.py' -> 'etl.py'. */
export function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

/** The lines as a question carries them: 'etl.py:19-23', or 'etl.py:22' for one. */
export function placeOf({ file, first, last }: CodeLines): string {
  return last > first ? `${file}:${first}-${last}` : `${file}:${first}`;
}

/** placeOf's other half, null for text that names no lines. */
export function readPlace(text: string): CodeLines | null {
  const match = PLACE.exec(text);
  if (!match) return null;
  const first = Number(match[2]);
  return { file: match[1] ?? "", first, last: Number(match[3] ?? first) };
}

/** 'lines 19–23', or 'line 22'. */
export function linesWords({ first, last }: LineRange): string {
  return last > first ? `lines ${first}–${last}` : `line ${first}`;
}

/** The lines as a chip shows them: 'etl.py 19–23'. */
export function chipWords({ file, first, last }: CodeLines): string {
  return `${fileName(file)} ${last > first ? `${first}–${last}` : first}`;
}

export function isSameLines(one: CodeLines | null, other: CodeLines | null): boolean {
  if (!one || !other) return one === other;
  return one.file === other.file && one.first === other.first && one.last === other.last;
}

/** The page's focus with the lines a question is about (which name their file), or, with none, the file that's open;
 * then the files it names with @. */
export function focusOnCode(
  focus: PageFocus,
  file: string,
  lines: CodeLines | null,
  mentions: MentionedFile[] = [],
): PageFocus {
  const parts = focus.parts.filter((part) => !FILE_KEYS.has(part.key));
  const about = lines?.file ?? file;
  if (about && !lines) parts.push({ key: "file", value: about, text: fileName(about) });
  if (lines) parts.push({ key: PLACE_KEY, value: placeOf(lines), text: placeOf(lines) });
  parts.push(...mentionParts(mentions));
  return { ...focus, kind: "code", parts };
}

/** The lines a question was about, from what the page showed when it was asked; null for one about none. */
export function linesOfTurn(turn: Pick<AgentTurn, "focus">): CodeLines | null {
  for (const chip of turn.focus ?? []) {
    const lines = isMention(chip) ? null : readPlace(chip);
    if (lines) return lines;
  }
  return null;
}

/** Lines of a file that were asked about, and how many answers there are. */
export interface AnsweredLines extends CodeLines {
  count: number;
}

/** Where in a file questions were answered, in the order they were first asked. */
export function answeredIn(turns: AgentTurn[], file: string): AnsweredLines[] {
  const found = new Map<string, AnsweredLines>();
  for (const turn of turns) {
    const lines = linesOfTurn(turn);
    if (lines?.file !== file) continue;
    const place = placeOf(lines);
    found.set(place, { ...lines, count: (found.get(place)?.count ?? 0) + 1 });
  }
  return [...found.values()];
}

/** The newest answer about these lines, null when there's none. */
export function answerAbout(turns: AgentTurn[], lines: CodeLines): AgentTurn | null {
  return turns.findLast((turn) => isSameLines(linesOfTurn(turn), lines)) ?? null;
}

/** A piece of an answer's words: plain text, or the lines it names. */
export interface WordPiece {
  text: string;
  lines: LineRange | null;
}

/** Text split where it names lines of the file ('line 22', 'lines 19-23'); a number past the file's end stays text. */
export function linesNamed(text: string, fileLines: number): WordPiece[] {
  const pieces: WordPiece[] = [];
  let from = 0;
  for (const match of text.matchAll(LINE_NAMED)) {
    const first = Number(match[1]);
    const last = Number(match[2] ?? first);
    if (first < 1 || last < first || last > fileLines) continue;
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), lines: null });
    pieces.push({ text: match[0], lines: { first, last } });
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), lines: null });
  return pieces;
}

/** A line the logs say failed: what it raised, how often, and the cause's message in full. */
export interface FailingLine {
  line: number;
  label: string;
  count: number;
}

const MESSAGE_MOST = 48;
const TRACEBACK_FRAME = /File "[^"]*", line (\d+), in [^\n\r]*[\n\r]+([^\n\r]*)/g;

/** The code a traceback logged for its line ('' when it logged none). */
function loggedCode(example: string, line: number): string {
  const frames = [...example.matchAll(TRACEBACK_FRAME)].filter((frame) => Number(frame[1]) === line);
  return frames.at(-1)?.[2]?.trim() ?? "";
}

/**
 * The line a cause failed on in the file as it is now: the one the traceback numbers when it still holds the code
 * that was logged, else the only line that does (the code moved since). 0 when neither, so no line is blamed for an
 * error of code that has changed.
 */
function lineNow(cause: PageCause, lines: string[]): number {
  const wanted = cause.frame?.line ?? 0;
  const code = loggedCode(cause.example, wanted);
  if (!code) return wanted >= 1 && wanted <= lines.length ? wanted : 0;
  if (lines[wanted - 1]?.trim() === code) return wanted;
  const holding = lines.flatMap((text, index) => (text.trim() === code ? [index + 1] : []));
  return holding.length === 1 ? (holding[0] ?? 0) : 0;
}

function causeLabel(cause: PageCause): string {
  const said = cause.message.startsWith(cause.kind) ? cause.message : `${cause.kind}: ${cause.message}`;
  const first = said.split(/[\n\r]/)[0] ?? said;
  const short = first.length > MESSAGE_MOST ? `${first.slice(0, MESSAGE_MOST - 1)}…` : first;
  return `${short} · ${cause.count.toLocaleString("en-US")} time${cause.count === 1 ? "" : "s"} in 24 h`;
}

/** The file's lines that failed, by the causes' tracebacks: the most frequent cause of each line, in line order. */
export function failingLines(causes: PageCause[], file: string, text: string): FailingLine[] {
  const lines = text.split("\n");
  const found = new Map<number, FailingLine>();
  for (const cause of causes) {
    if (cause.frame?.path !== file) continue;
    const line = lineNow(cause, lines);
    if (!line || (found.get(line)?.count ?? 0) >= cause.count) continue;
    found.set(line, { line, label: causeLabel(cause), count: cause.count });
  }
  return [...found.values()].sort((one, other) => one.line - other.line);
}

/** New lines that go in under a line of the file (0 for the top). */
export interface AddedLines {
  after: number;
  lines: string[];
}

/** What a change does to the file: the lines it takes out, the ones it puts in, and the last line it touches. */
export interface ChangeRows {
  removed: number[];
  added: AddedLines[];
  end: number;
}

/** How many of the last lines from each pair of places on are the same (the longest common subsequence's table). */
function sameAhead(old: readonly string[], now: readonly string[]): number[][] {
  const table = Array.from({ length: old.length + 1 }, () => new Array<number>(now.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      const row = table[i] as number[];
      const below = table[i + 1] as number[];
      row[j] = old[i] === now[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return table;
}

/** A change line by line, so lines it repeats as they are stay as they are. */
export function changeRows({ start, old, new: now }: CodeChange): ChangeRows {
  const same = sameAhead(old, now);
  const removed: number[] = [];
  const added: AddedLines[] = [];
  let [i, j] = [0, 0];
  while (i < old.length || j < now.length) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      i += 1;
      j += 1;
    } else if (i < old.length && (j >= now.length || (same[i + 1]?.[j] ?? 0) >= (same[i]?.[j + 1] ?? 0))) {
      removed.push(start + i);
      i += 1;
    } else {
      const after = start + i - 1;
      const group = added.at(-1);
      if (group?.after === after) group.lines.push(now[j] ?? "");
      else added.push({ after, lines: [now[j] ?? ""] });
      j += 1;
    }
  }
  return { removed, added, end: start + old.length - 1 };
}

/** Whether the lines a change takes out are the file's own, where it says they are. */
export function changeFits(change: CodeChange, text: string): boolean {
  const there = text.split("\n").slice(change.start - 1, change.start - 1 + change.old.length);
  return there.length === change.old.length && there.every((line, index) => line === change.old[index]);
}

/** What copying a change gives, and what it goes in place of: 'lines 20–23'. */
export function changeReplaces(change: CodeChange): string {
  return linesWords({ first: change.start, last: change.start + change.old.length - 1 });
}

const WIDEST_STEP = 8;

/** How many spaces a level of indentation is in a file: the smallest step in up to it, 4 when it shows none. */
export function indentStep(text: string): number {
  let before = 0;
  let step = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const deeper = indent - before;
    if (deeper > 1 && deeper <= WIDEST_STEP && (!step || deeper < step)) step = deeper;
    before = indent;
  }
  return step || 4;
}

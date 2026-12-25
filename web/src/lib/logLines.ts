/**
 * How a run's log reads in the Logs tab's panel, none of it asking AWS: which lines each view keeps (every line, the
 * function's own, errors and warnings), each line's time since the run started and its level's badge, the stretch
 * around a failed run's problem shown first, a traceback split into rows with the function's own failing line marked,
 * and a REPORT line's numbers as chips.
 */

import type { Failing, ReportNumbers, RunLine } from "../api/types";
import { runTime } from "./runs";

/** Which lines the panel shows. */
export type LineMode = "all" | "own" | "problems";

export const LINE_MODES: { key: LineMode; label: string }[] = [
  { key: "all", label: "Every line" },
  { key: "own", label: "Its own" },
  { key: "problems", label: "Errors and warnings" },
];

/** Lines shown on either side of a failed run's first and last problem before "Show all". */
export const AROUND_PROBLEM = 2;

const LAMBDA_LEVELS = new Set(["platform", "report"]);
const PROBLEM_LEVELS = new Set(["error", "warn"]);
const BADGES: Record<string, string> = {
  error: "ERROR",
  warn: "WARN",
  ok: "OK",
  info: "INFO",
  debug: "DEBUG",
  report: "REPORT",
};
const PLATFORM_WORD = /^(START|END|INIT_START|INIT_REPORT|EXTENSION|TELEMETRY|platform\.\w+)/;
const PYTHON_FRAME = /^\s*File "(?<path>[^"]+)", line (?<line>\d+)/;
const NODE_FRAME = /^\s*at .*?(?<path>\/[^\s():]+):(?<line>\d+)/;
const TASK_ROOT = "/var/task/";

/** Whether a line reports a problem: an error or a warning. */
export function isProblem(line: RunLine): boolean {
  return line.error || PROBLEM_LEVELS.has(line.level);
}

/** Whether a view keeps a line: every line, the function's own (not Lambda's START, END and REPORT), or problems. */
export function keepsLine(mode: LineMode, line: RunLine): boolean {
  if (mode === "own") return !LAMBDA_LEVELS.has(line.level);
  if (mode === "problems") return isProblem(line);
  return true;
}

/** A line's time from its run's start: '+812 ms', '+5.70 s', 'before' for start-up lines logged before it. */
export function sinceStart(lineTime: string, runStart: string): string {
  const ms = Date.parse(lineTime) - Date.parse(runStart);
  if (Number.isNaN(ms)) return "";
  if (ms < 0) return "before";
  return `+${runTime(ms)}`;
}

/** The badge a line's level shows: 'ERROR', 'INFO', Lambda's own word ('START', 'END') for its lines, '' for none. */
export function levelBadge(line: RunLine): string {
  if (line.level === "platform") {
    const word = PLATFORM_WORD.exec(line.body)?.[1] ?? "LAMBDA";
    return word.replace("platform.", "").toUpperCase();
  }
  if (line.error && !line.level) return "ERROR";
  return BADGES[line.level] ?? "";
}

/** The stretch of lines a failed run opens on: from AROUND_PROBLEM before its first problem to as many after its last. */
export function problemWindow(lines: RunLine[], around = AROUND_PROBLEM): { from: number; to: number } | null {
  const first = lines.findIndex(isProblem);
  if (first < 0) return null;
  const last = lines.length - 1 - [...lines].reverse().findIndex(isProblem);
  return { from: Math.max(0, first - around), to: Math.min(lines.length, last + around + 1) };
}

/** One row of a line's body: plain text, a frame of a traceback, or the code a Python frame shows under it. */
export interface BodyRow {
  text: string;
  kind: "text" | "frame" | "code";
  /** The function's own failing line: the frame the server named, and its code. */
  hot: boolean;
}

function frameAt(text: string): { path: string; line: number } | null {
  const found = PYTHON_FRAME.exec(text) ?? NODE_FRAME.exec(text);
  if (!found?.groups) return null;
  const path = (found.groups.path ?? "").replace(/^\/+/, "/");
  return { path: path.startsWith(TASK_ROOT) ? path.slice(TASK_ROOT.length) : path, line: Number(found.groups.line) };
}

/** A line's body as rows: a traceback's frames marked, the failing one (and the code under a Python frame) hot. */
export function bodyRows(body: string, failing: Failing | null): BodyRow[] {
  const rows: BodyRow[] = [];
  let afterFrame: BodyRow | null = null;
  for (const text of body.split("\n")) {
    const frame = frameAt(text);
    if (frame) {
      const hot = failing !== null && frame.path === failing.path && frame.line === failing.line;
      afterFrame = { text, kind: "frame", hot };
      rows.push(afterFrame);
      continue;
    }
    const isCode = afterFrame !== null && PYTHON_FRAME.test(afterFrame.text) && /^\s{4,}\S/.test(text);
    rows.push({ text, kind: isCode ? "code" : "text", hot: isCode && Boolean(afterFrame?.hot) });
    afterFrame = null;
  }
  return rows;
}

/** A REPORT line as chips: run time, billed, memory used of its size, and the start-up time of a cold start. */
export function reportChips(numbers: ReportNumbers): { label: string; value: string }[] {
  const chips: { label: string; value: string }[] = [];
  if (numbers.duration_ms !== null) chips.push({ label: "ran", value: runTime(numbers.duration_ms) });
  if (numbers.billed_ms !== null) chips.push({ label: "billed", value: runTime(numbers.billed_ms) });
  if (numbers.max_memory_mb !== null && numbers.memory_mb !== null)
    chips.push({
      label: "memory",
      value: `${numbers.max_memory_mb} of ${numbers.memory_mb.toLocaleString("en-US")} MB`,
    });
  if (numbers.init_ms !== null) chips.push({ label: "cold start", value: runTime(numbers.init_ms) });
  return chips;
}

/** The lines as plain text to copy: each line's time and its text as the table reads it. */
export function linesText(lines: RunLine[]): string {
  return lines.map((line) => `${line.time}  ${line.text}`).join("\n");
}

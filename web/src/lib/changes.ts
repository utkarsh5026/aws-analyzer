/**
 * The Changes tab's logic, pure: its addresses, a unified diff as numbered rows, the versions its rail shows and the
 * file it opens.
 */

import type { ChangesPage, FileChange, NewCall, VersionStop } from "../api/changes";
import { CHANGES_TAB, functionPage, LAMBDA } from "./pages";

export const LATEST = "$LATEST";
/** How many versions the rail shows; the lists beside it hold every one. */
const RAIL_MOST = 9;

export type RowKind = "hunk" | "same" | "added" | "removed";

/** One line of a diff: its number on each side (null where it isn't), and its text without the +, - or space. */
export interface DiffRow {
  kind: RowKind;
  old: number | null;
  new: number | null;
  text: string;
}

/** What the server is asked: '' for a side it picks itself. */
export function changesAddress(name: string, args: Record<string, string>): string {
  const query = new URLSearchParams();
  if (args.old) query.set("old", args.old);
  if (args.new) query.set("new", args.new);
  const asked = query.toString();
  return `api/${LAMBDA}/functions/${encodeURIComponent(name)}/changes${asked ? `?${asked}` : ""}`;
}

/** The tab's address with two versions, and the file open in it, '' leaving each to the page. */
export function changesRoute(name: string, { old = "", new: after = "", file = "" }: Record<string, string>): string {
  const options = Object.entries({ old, new: after, file }).filter(([, value]) => value);
  return functionPage(name, CHANGES_TAB, Object.fromEntries(options));
}

/** Where '@@ -12,4 +12,6 @@' starts on each side. */
function hunkStart(line: string): [number, number] {
  const found = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
  return found ? [Number(found[1]), Number(found[3])] : [1, 1];
}

/** A file's unified diff as rows, each with its line number on the side or sides it's on. */
export function diffRows(lines: string[]): DiffRow[] {
  let before = 1;
  let after = 1;
  const rows: DiffRow[] = [];
  for (const line of lines) {
    const text = line.slice(1);
    if (line.startsWith("@@")) {
      [before, after] = hunkStart(line);
      rows.push({ kind: "hunk", old: null, new: null, text: line });
    } else if (line.startsWith("+")) {
      rows.push({ kind: "added", old: null, new: after, text });
      after += 1;
    } else if (line.startsWith("-")) {
      rows.push({ kind: "removed", old: before, new: null, text });
      before += 1;
    } else {
      rows.push({ kind: "same", old: before, new: after, text });
      before += 1;
      after += 1;
    }
  }
  return rows;
}

/** How many lines aren't shown between one hunk and the next, for the row that stands for them; 0 before the first. */
export function linesSkipped(rows: DiffRow[], at: number): number {
  const before = rows[at - 1];
  const next = rows[at + 1];
  if (!before || !next) return 0;
  if (before.new !== null && next.new !== null) return next.new - before.new - 1;
  if (before.old !== null && next.old !== null) return next.old - before.old - 1;
  return 0;
}

/** The file the tab shows: the one the address names, else the first that has lines to read, else the first. */
export function shownFile(files: FileChange[], asked: string): FileChange | null {
  return files.find((file) => file.path === asked) ?? files.find((file) => file.lines.length) ?? files[0] ?? null;
}

/** The new AWS calls in a file, by their line. */
export function callsByLine(calls: NewCall[], file: string): Map<number, NewCall[]> {
  const found = new Map<number, NewCall[]>();
  for (const call of calls) {
    if (call.file !== file) continue;
    found.set(call.line, [...(found.get(call.line) ?? []), call]);
  }
  return found;
}

/** The versions the rail shows, oldest first: the newest few, and the two compared when they're older. */
export function railStops(page: ChangesPage): VersionStop[] {
  const compared = new Set([page.old?.ref, page.new.ref]);
  const shown = page.versions.filter((stop, index) => index < RAIL_MOST || compared.has(stop.ref));
  return shown.reverse();
}

/** "v3", or "$LATEST" as it is: a version's name under its dot. */
export function stopName(ref: string): string {
  return ref === LATEST ? LATEST : `v${ref}`;
}

/** Whether a stop is between the two versions compared, or one of them, on a rail drawn oldest first. */
export function isBetween(stops: VersionStop[], page: ChangesPage, index: number): boolean {
  const ends = [page.old?.ref, page.new.ref].map((ref) => stops.findIndex((stop) => stop.ref === ref));
  if (ends.includes(-1)) return false;
  return index >= Math.min(...ends) && index <= Math.max(...ends);
}

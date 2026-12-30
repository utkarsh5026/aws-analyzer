/**
 * What a payload says in a line, the date a number stands for, the frames of a traceback, and what's searched when
 * someone types in Find.
 */

import { humanSize } from "../progress";
import { isGrid, isRows } from "./shape";
import { hasParts, isBlank, isMap, type Payload, type Plain, type PlainMap, pathKey } from "./types";

const SHORT_TEXT = 40;
const TELLING_MOST = 4;
const WALK_KEYS_MOST = 40;
const MANY_KEYS = 30;
const LINE_CHARS = 120;
const LONG_TEXT = 120;
const SKIPPED_KEY = /(id$|^type$|^version$|^\d+$)/i;

const MS = 1000;
/** Epoch seconds and milliseconds from 2001 to 2039: numbers in between are read as dates. */
const FIRST_SECOND = 1_000_000_000;
const LAST_SECOND = 2_200_000_000;
const EPOCH_DIGITS = /^\d{10}(\d{3})?$/;
const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function counted(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

export function dateWords(milliseconds: number): string {
  return `${DATE.format(milliseconds)} UTC`;
}

/** The milliseconds an epoch number in seconds or milliseconds stands for; null for any other value. */
export function epochOf(value: Plain): number | null {
  const isDigits = typeof value === "string" && EPOCH_DIGITS.test(value);
  if (!isDigits && (typeof value !== "number" || !Number.isInteger(value))) return null;
  const number = Number(value);
  if (number > FIRST_SECOND && number < LAST_SECOND) return number * MS;
  return number > FIRST_SECOND * MS && number < LAST_SECOND * MS ? number : null;
}

/** The moment an epoch number stands for: 1779962531 -> '28 May 2026, 10:02 UTC'; '' for any other value. */
export function momentOf(value: Plain): string {
  const moment = epochOf(value);
  return moment === null ? "" : dateWords(moment);
}

/** Whether an attribute is worth a tab of its own: it holds more than a short value. */
export function isPayload(payload: Payload): boolean {
  if (payload.kind === "map" || payload.kind === "list")
    return hasParts(payload.value) && Object.keys(payload.value).length > 0;
  return payload.kind !== "text" || payload.text.length > LONG_TEXT;
}

/** The first few short values in a payload, wherever they are: 'status paid · total 412.5'. */
function tellingValues(payload: Payload): string {
  const found: string[] = [];
  const visit = (from: Payload, value: Plain, path: string[]) => {
    if (!hasParts(value) || Object.keys(value).length > WALK_KEYS_MOST) return;
    for (const [key, each] of Object.entries(value)) {
      if (found.length >= TELLING_MOST) return;
      const inside = [...path, key];
      const inner = from.inner.get(pathKey(inside));
      if (inner?.value !== undefined) visit(inner, inner.value, []);
      else if (hasParts(each)) visit(from, each, inside);
      else if (!isBlank(each) && String(each).length < SHORT_TEXT && !SKIPPED_KEY.test(key))
        found.push(`${key} ${each}`);
    }
  };
  if (payload.value !== undefined) visit(payload, payload.value, []);
  return found.join(" · ");
}

function rowsWords(rows: PlainMap[]): string {
  const columns = new Set<string>();
  for (const row of rows) for (const column of Object.keys(row)) columns.add(column);
  return `${counted(rows.length, "row")}, ${counted(columns.size, "column")}`;
}

function valueWords(payload: Payload): string {
  const { value } = payload;
  if (isGrid(value)) return `${value.length} × ${value[0]?.length} numbers`;
  if (isRows(value)) return rowsWords(value);
  if (Array.isArray(value)) return counted(value.length, "item");
  if (!isMap(value)) return "";
  const keys = Object.keys(value).length;
  return keys > MANY_KEYS ? counted(keys, "key") : tellingValues(payload) || counted(keys, "key");
}

function jwtWords(claims: Plain | undefined): string {
  if (!isMap(claims)) return "";
  const ends = momentOf(claims.exp ?? null);
  const who = typeof claims.sub === "string" ? claims.sub : "";
  return [who, ends ? `ends ${ends}` : ""].filter(Boolean).join(", ");
}

/** What a payload holds, in a line. */
export function summaryOf(payload: Payload): string {
  const { kind, text, picture, grew, levels, broken, value } = payload;
  if (kind === "image") return picture ? `${picture.format}, ${humanSize(picture.size)}` : "";
  if (kind === "packed") return `more than ${humanSize(grew?.opened ?? 0)} once opened`;
  if (kind === "deep") return counted(levels ?? 0, "level");
  if (kind === "guarded") return "shown as it's written";
  if (kind === "binary") return humanSize((text.length * 3) / 4);
  if (kind === "broken") return broken?.isCut ? `stops at line ${broken.line}` : `goes wrong on line ${broken?.line}`;
  if (kind === "trace") return (text.split("\n").at(-1) ?? "").slice(0, LINE_CHARS);
  if (kind === "text") return text.slice(0, LINE_CHARS);
  if (kind === "jwt" && isMap(value)) return jwtWords(value.claims);
  return valueWords(payload);
}

/** Everything a payload says as one lowercase text, what's inside it too. */
export function searchedText(payload: Payload): string {
  const own = payload.text || (payload.value === undefined ? "" : JSON.stringify(payload.value));
  return [own.toLowerCase(), ...[...payload.inner.values()].map(searchedText)].join("\n");
}

/** Whether a value, or its name, holds what's searched for (in lowercase). */
export function holds(name: string, value: Plain, words: string): boolean {
  if (name.toLowerCase().includes(words)) return true;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.toLowerCase().includes(words);
}

export interface TraceFrame {
  file: string;
  line: string;
  name: string;
  code: string;
  isLibrary: boolean;
}

export interface TraceStory {
  error: string;
  message: string;
  frames: TraceFrame[];
  /** The last frame of the program's own code, where to look first; -1 when every frame is a library's. */
  stoppedAt: number;
}

const FRAME = /^\s*File "(.+)", line (\d+)(?:, in (.+))?$/;
const LIBRARY = /(site-packages|dist-packages|\/lib\/python|\/var\/runtime\/|\/var\/lang\/|\/opt\/python|<frozen )/;
const LAST_ERROR = /^([\w.]+)(?::\s?([\s\S]*))?$/;

/** A Python traceback as its frames and the error it ends with. */
export function traceStory(text: string): TraceStory {
  const lines = text.trimEnd().split("\n");
  const frames: TraceFrame[] = [];
  let lastFrameLine = 0;
  lines.forEach((line, at) => {
    const [, file, number = "", name = "<module>"] = FRAME.exec(line) ?? [];
    if (!file) return;
    const next = lines[at + 1] ?? "";
    const code = next.startsWith("    ") && !FRAME.test(next) ? next.trim() : "";
    frames.push({ file, line: number, name, code, isLibrary: LIBRARY.test(file) });
    lastFrameLine = at;
  });
  const ending = lines.findIndex((line, at) => at > lastFrameLine && /^\S/.test(line));
  const said = ending < 0 ? (lines.at(-1) ?? "") : lines.slice(ending).join("\n");
  const [, error = said, message = ""] = LAST_ERROR.exec(said) ?? [];
  return { error, message, frames, stoppedAt: frames.findLastIndex((frame) => !frame.isLibrary) };
}

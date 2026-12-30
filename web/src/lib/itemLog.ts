/**
 * Whether a table's items are the lines of a log, worked out from what its attributes hold: one is a time, one a level
 * (INFO, ERROR) and one a message. Then they read as a timeline: in runs, by what their keys start with, and in each run
 * by the attribute whose value holds for several lines on end, such as the step that wrote them.
 */

import type { ItemRow, OneItem } from "../api/dynamodb";
import { type KeyPart, namedParts, shortened } from "./itemKey";
import { sinceStart } from "./logLines";
import { own } from "./payload/types";
import { epochOf } from "./payload/words";

const FEWEST_LINES = 3;
/** Some lines of a log lack an attribute or hold something else in it. */
const MOST = 0.9;
const LINES_PER_GROUP = 1.5;
/** A step seldom comes back once another began, though a retry or a loop does; a logger comes and goes. */
const COMES_BACK_MOST = 1.3;
const GROUP_CHARS = 60;
const PARTS = "#";

/** A level's word as ui/LogLook.tsx names it. */
const LEVELS: Record<string, string> = {
  trace: "debug",
  debug: "debug",
  info: "info",
  information: "info",
  notice: "info",
  success: "ok",
  warn: "warn",
  warning: "warn",
  error: "error",
  err: "error",
  critical: "error",
  fatal: "error",
};
const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}([.,]\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const ZONED = /(Z|[+-]\d{2}:?\d{2})$/;
const TIME_NAMED = /^(time|timestamp|ts|@timestamp|logged_at|created_at)$/i;
const MESSAGE_NAMED = /^(message|msg|text|log|line|body)$/i;
const ID_LIKE = /[0-9a-f]{8}-[0-9a-f]{4}-|^[0-9a-f]{12,}$/i;
const NUMBER_LIKE = /^-?\d+(\.\d+)?$/;

/** Which attribute says what in a log's items; '' for one there isn't. */
export interface LogShape {
  time: string;
  level: string;
  message: string;
  /** What lines are grouped by. */
  group: string;
  /** When their run started. */
  start: string;
}

/** A value whole when the page has it so, else as its cell shows it. */
export function textOf(row: ItemRow, column: string): string {
  const whole = own(row.whole, column);
  return typeof whole === "string" ? whole : (own(row.cells, column)?.text ?? "");
}

/** A time as milliseconds, NaN for any other text; one that names no zone is read as UTC. */
export function timeOf(text: string): number {
  if (!ISO_TIME.test(text)) return epochOf(text) ?? Number.NaN;
  return Date.parse(ZONED.test(text) ? text : `${text.replace(" ", "T").replace(",", ".")}Z`);
}

export function levelOf(text: string): string {
  return own(LEVELS, text.toLowerCase()) ?? "";
}

function mostHold(rows: ItemRow[], column: string, test: (text: string) => boolean): boolean {
  return rows.filter((row) => test(textOf(row, column))).length >= rows.length * MOST;
}

function distinct(rows: ItemRow[], column: string): number {
  return new Set(rows.map((row) => textOf(row, column))).size;
}

/** The parts of a line's sort key before its time. */
function runParts(row: ItemRow, keys: string[]): string[] {
  const parts = textOf(row, keys[1] ?? "").split(PARTS);
  const timeAt = parts.findIndex((part) => !Number.isNaN(timeOf(part)));
  return parts.slice(0, Math.max(0, timeAt));
}

/** What tells one run's lines from another's: their partition key, and what their sort key says before its time. */
function runOf(row: ItemRow, keys: string[]): string {
  return [textOf(row, keys[0] ?? ""), ...runParts(row, keys)].join(PARTS);
}

/** What a run's lines have in common, named: its partition key, then each part of what its sort keys start with. */
function runNames(row: ItemRow, keys: string[]): KeyPart[] {
  const [partition = ""] = keys;
  const others = Object.keys(row.cells).filter((name) => !keys.includes(name));
  const values = others.map((name) => ({ name, text: textOf(row, name) }));
  const parts = namedParts(runParts(row, keys), values).map(({ name, text }) => ({
    name: name || (keys[1] ?? ""),
    text,
  }));
  return [{ name: partition, text: textOf(row, partition) }, ...parts];
}

function runsOf(rows: ItemRow[], keys: string[]): Map<string, ItemRow[]> {
  const runs = new Map<string, ItemRow[]>();
  for (const row of rows) {
    const run = runOf(row, keys);
    const known = runs.get(run);
    if (known) known.push(row);
    else runs.set(run, [row]);
  }
  return runs;
}

/** How many times a column's value changes from one line to the next, in every run. */
function stretches(runs: ItemRow[][], column: string): number {
  let count = 0;
  for (const rows of runs)
    rows.forEach((row, at) => {
      const before = rows[at - 1];
      if (!before || textOf(before, column) !== textOf(row, column)) count += 1;
    });
  return count;
}

/** The attribute whose value holds for several lines on end and seldom comes back: the one that cuts them finest. */
function groupColumn(rows: ItemRow[], runs: ItemRow[][], columns: string[]): string {
  let best = { column: "", cuts: 0 };
  for (const column of columns) {
    const isWord = (text: string) =>
      text !== "" && text.length <= GROUP_CHARS && !ID_LIKE.test(text) && !NUMBER_LIKE.test(text);
    if (distinct(rows, column) < 2 || !mostHold(rows, column, isWord)) continue;
    const cuts = stretches(runs, column);
    const values = runs.reduce((total, run) => total + distinct(run, column), 0);
    const isSteady = cuts * LINES_PER_GROUP <= rows.length && cuts <= values * COMES_BACK_MOST;
    if (isSteady && cuts > best.cuts) best = { column, cuts };
  }
  return best.column;
}

/** A time that's the same for a whole run, and before all its lines. */
function startColumn(runs: ItemRow[][], times: string[], time: string): string {
  const starts = (column: string) =>
    runs.every((rows) => {
      const start = timeOf(textOf(rows[0] as ItemRow, column));
      return distinct(rows, column) === 1 && rows.every((row) => start <= timeOf(textOf(row, time)));
    });
  return times.find((column) => column !== time && starts(column)) ?? "";
}

/** What each attribute says when the items are a log's lines; null when they aren't. */
export function logShape(rows: ItemRow[], keys: string[]): LogShape | null {
  if (rows.length < FEWEST_LINES) return null;
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row.cells)))].filter((name) => !keys.includes(name));
  const times = columns.filter((column) => mostHold(rows, column, (text) => !Number.isNaN(timeOf(text))));
  const moving = times.filter((column) => distinct(rows, column) > 1);
  const time = moving.find((column) => TIME_NAMED.test(column)) ?? moving[0] ?? "";
  const level = columns.find((column) => mostHold(rows, column, (text) => levelOf(text) !== "")) ?? "";
  const message = columns.find((column) => MESSAGE_NAMED.test(column) && mostHold(rows, column, Boolean)) ?? "";
  if (!time || !level || !message) return null;
  const runs = [...runsOf(rows, keys).values()];
  const others = columns.filter((column) => ![...times, level, message].includes(column));
  return { time, level, message, group: groupColumn(rows, runs, others), start: startColumn(runs, times, time) };
}

export interface LogLine {
  /** Where its item is among the ones read. */
  at: number;
  /** A level as ui/LogLook.tsx names it, '' for a word it doesn't know. */
  level: string;
  levelWord: string;
  /** How long after its run started, '+4.9 s'; its time of day when the start isn't known. */
  when: string;
  /** Its time in full. */
  time: string;
  message: string;
  /** The message in a line. */
  said: string;
}

export interface LogGroup {
  name: string;
  lines: LogLine[];
}

export interface LogRun {
  id: string;
  /** What its lines' keys share, each part by its attribute's name. */
  names: KeyPart[];
  /** When it started, or its first line's time when that isn't known. */
  start: string;
  groups: LogGroup[];
}

const FULL = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});
const ISO_CLOCK = { from: 11, to: 23 };

function clockOf(text: string): string {
  const time = timeOf(text);
  return Number.isNaN(time) ? text : new Date(time).toISOString().slice(ISO_CLOCK.from, ISO_CLOCK.to);
}

/** A time in words: '30 Dec 2026, 07:24:49 UTC'; without the zone when it names none. */
export function timeWords(text: string): string {
  const time = timeOf(text);
  if (Number.isNaN(time)) return text;
  const isZoned = !ISO_TIME.test(text) || ZONED.test(text);
  return `${FULL.format(time)}${isZoned ? " UTC" : ""}`;
}

/** One item as a log's line. */
export function lineOf(row: ItemRow, at: number, shape: LogShape): LogLine {
  const time = textOf(row, shape.time);
  const start = shape.start ? textOf(row, shape.start) : "";
  const iso = (text: string) => new Date(timeOf(text)).toISOString();
  const hasBoth = !Number.isNaN(timeOf(time)) && !Number.isNaN(timeOf(start));
  const message = textOf(row, shape.message);
  const levelWord = textOf(row, shape.level);
  return {
    at,
    level: levelOf(levelWord),
    levelWord,
    when: hasBoth ? sinceStart(iso(time), iso(start)) : clockOf(time),
    time,
    message,
    said: shortened(message),
  };
}

/** Rows in the order of their times, unless they already go one way, up or down: then as they were asked for. */
function inOrder(places: number[], rows: ItemRow[], time: string): number[] {
  const at = (place: number) => timeOf(textOf(rows[place] as ItemRow, time));
  const goes = (way: number) =>
    places.every((place, index) => !index || way * (at(place) - at(places[index - 1] as number)) >= 0);
  return goes(1) || goes(-1) ? places : [...places].sort((one, other) => at(one) - at(other));
}

/** The items as runs of grouped lines. */
export function logRuns(rows: ItemRow[], keys: string[], shape: LogShape): LogRun[] {
  const places = new Map<string, number[]>();
  rows.forEach((row, at) => {
    const run = runOf(row, keys);
    places.set(run, [...(places.get(run) ?? []), at]);
  });
  return [...places].map(([id, own]) => {
    const groups: LogGroup[] = [];
    const ordered = inOrder(own, rows, shape.time);
    for (const at of ordered) {
      const row = rows[at] as ItemRow;
      const name = shape.group ? textOf(row, shape.group) : "";
      const last = groups.at(-1);
      const line = lineOf(row, at, shape);
      if (last?.name === name) last.lines.push(line);
      else groups.push({ name, lines: [line] });
    }
    const first = rows[ordered[0] as number] as ItemRow;
    return { id, names: runNames(first, keys), start: textOf(first, shape.start || shape.time), groups };
  });
}

/** Where each row is as the timeline has them, top to bottom. */
export function timelineOrder(rows: ItemRow[], keys: string[], shape: LogShape): number[] {
  return logRuns(rows, keys, shape).flatMap(({ groups }) => groups.flatMap(({ lines }) => lines.map(({ at }) => at)));
}

/** An open item as a row, to read it as a line of the log. */
export function rowOfItem(item: OneItem): ItemRow {
  const cells = item.fields.map(({ name, type, value }) => [name, { type, text: value === null ? "" : String(value) }]);
  const whole = item.fields.map(({ name, value }) => [name, value]);
  return {
    key: "",
    size: item.size,
    cells: Object.fromEntries(cells),
    whole: Object.fromEntries(whole),
    left_out: [],
  };
}

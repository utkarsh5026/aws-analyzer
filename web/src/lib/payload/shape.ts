/**
 * The shape of a value, which picks how it's drawn: a list of alike maps is a table, and a table only works while a row
 * fits across the page, so a wide one shows the columns that tell its rows apart, says once what's the same in every row,
 * and counts the empty ones. Rows that share no columns, lists of several kinds of thing, long lists of numbers and grids
 * of them each have a look of their own.
 */

import { hasParts, isBlank, isMap, own, type Plain, type PlainMap } from "./types";

/** A table with more columns than this is wide: it shows `COLUMNS_SHOWN` of them. */
export const PLAIN_COLUMNS = 8;
export const COLUMNS_SHOWN = 7;
const KINDS_MOST = 8;
const FEWEST_TO_COMPARE = 3;
const ALIKE = 0.75;
const FILLED = 0.3;
const GRID_SIDE = 5;
const NUMBERS_FEWEST = 20;
const SHORT_LIST = 8;
const CHAIN_MOST = 16;
/** A longer text gets a line of its own, in a list or a list's only map. */
const SHORT_TEXT = 60;

const NUMBER = /^-?\d+(\.\d+)?$/;
/** What people look for in a row first, best first; a numbered column (feature_07) is what they look for last. */
const TELLING: RegExp[] = [
  /(^|_)(id|name|key|sku|customer|user)$/i,
  /status|state|type|error|result/i,
  /date|time|(^|_)at$/i,
  /total|amount|price|cost|count|qty/i,
];
const NUMBERED = /_?\d+$/;

export function isNumeric(value: Plain | undefined): boolean {
  return typeof value === "number" || (typeof value === "string" && NUMBER.test(value));
}

/** Whether a list's only map reads whole as a table's one row: few columns, each a short value. */
function fitsOneRow(row: PlainMap): boolean {
  const values = Object.values(row);
  return (
    values.length > 0 &&
    values.length <= PLAIN_COLUMNS &&
    values.every((each) => !hasParts(each) && String(each).length <= SHORT_TEXT)
  );
}

/** Maps to draw as a table: two or more, or one that fits a row, so an order of one line looks like an order of three. */
export function isRows(value: Plain | undefined): value is PlainMap[] {
  if (!Array.isArray(value) || !value.every(isMap)) return false;
  const [first, ...others] = value;
  return first !== undefined && (others.length > 0 || fitsOneRow(first));
}

export interface ColumnKinds {
  all: string[];
  /** Differ from row to row. */
  different: string[];
  /** Hold the same in every row. */
  same: string[];
  empty: string[];
  /** The ones to show at first, in the rows' own order. */
  shown: string[];
}

function tellingPlace(column: string): number {
  const place = TELLING.findIndex((pattern) => pattern.test(column));
  if (place >= 0) return place;
  return TELLING.length + (NUMBERED.test(column) ? 1 : 0);
}

/** The columns most worth a look, best first by their names, kept in the order they came. */
export function mostTelling(columns: string[], most: number): string[] {
  const ranked = columns.map((column, at) => ({ column, at, place: tellingPlace(column) }));
  ranked.sort((one, other) => one.place - other.place || one.at - other.at);
  return ranked
    .slice(0, most)
    .sort((one, other) => one.at - other.at)
    .map(({ column }) => column);
}

/** What each column of some rows is good for. */
export function columnKinds(rows: PlainMap[]): ColumnKinds {
  const all = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const kinds: ColumnKinds = { all, different: [], same: [], empty: [], shown: all };
  for (const column of all) {
    const first = JSON.stringify(own(rows[0] ?? {}, column));
    if (rows.every((row) => isBlank(own(row, column)))) kinds.empty.push(column);
    else if (rows.length >= FEWEST_TO_COMPARE && rows.every((row) => JSON.stringify(own(row, column)) === first))
      kinds.same.push(column);
    else kinds.different.push(column);
  }
  if (all.length > PLAIN_COLUMNS) {
    const worthShowing = kinds.different.length ? kinds.different : all;
    kinds.shown = mostTelling(worthShowing, COLUMNS_SHOWN);
  }
  return kinds;
}

/** A row and where it is in its list. */
export interface PlacedRow {
  at: number;
  row: PlainMap;
}

export interface RowKind {
  name: string;
  rows: PlacedRow[];
}

const NAMED_BY = ["type", "kind", "event"];
const NAME_KEYS = 3;

function kindOf(row: PlainMap): string {
  const named = NAMED_BY.map((key) => own(row, key)).find((value) => typeof value === "string" && value !== "");
  return typeof named === "string" ? named : Object.keys(row).sort().join("\n");
}

function kindName(row: PlainMap): string {
  const kind = kindOf(row);
  return kind.includes("\n") ? `${Object.keys(row).slice(0, NAME_KEYS).join(", ")}…` : kind;
}

function byKind(rows: PlainMap[]): RowKind[] {
  const kinds = new Map<string, RowKind>();
  rows.forEach((row, at) => {
    const kind = kindOf(row);
    const known = kinds.get(kind);
    if (known) known.rows.push({ at, row });
    else kinds.set(kind, { name: kindName(row), rows: [{ at, row }] });
  });
  return [...kinds.values()];
}

/** How full a table of these rows' commonest columns would be, 0 to 1. */
function fullness(rows: PlainMap[], columns = Number.POSITIVE_INFINITY): number {
  const counts = new Map<string, number>();
  for (const row of rows) for (const column of Object.keys(row)) counts.set(column, (counts.get(column) ?? 0) + 1);
  const commonest = [...counts.values()].sort((one, other) => other - one).slice(0, columns);
  if (!commonest.length) return 0;
  return commonest.reduce((sum, count) => sum + count, 0) / (commonest.length * rows.length);
}

/** Whether rows that differ still make one short table: few columns in all, and one that every row has. */
function isOneSmallTable(rows: PlainMap[]): boolean {
  const columns = new Set(rows.flatMap((row) => Object.keys(row)));
  return (
    columns.size <= PLAIN_COLUMNS && [...columns].some((column) => rows.every((row) => Object.hasOwn(row, column)))
  );
}

/** One table for alike rows, one for each kind of a few kinds; none when they share too little for a table to hold much. */
export function tablesOf(rows: PlainMap[]): RowKind[] {
  const whole = [{ name: "", rows: rows.map((row, at) => ({ at, row })) }];
  if (fullness(rows) >= ALIKE || isOneSmallTable(rows)) return whole;
  const kinds = byKind(rows);
  if (kinds.length > 1 && kinds.length <= KINDS_MOST)
    return kinds.sort((one, other) => one.rows.length - other.rows.length);
  return fullness(rows, COLUMNS_SHOWN) >= FILLED ? whole : [];
}

/** Rows of as many numbers each: a grid, drawn as a picture. */
export function isGrid(value: Plain | undefined): value is number[][] {
  if (!Array.isArray(value) || value.length < GRID_SIDE) return false;
  const width = Array.isArray(value[0]) ? value[0].length : 0;
  if (width < GRID_SIDE) return false;
  return value.every(
    (row) => Array.isArray(row) && row.length === width && row.every((each) => typeof each === "number"),
  );
}

/** A list of numbers too long to read one by one, such as an embedding. */
export function isManyNumbers(value: Plain | undefined): value is number[] {
  return Array.isArray(value) && value.length > NUMBERS_FEWEST && value.every((each) => typeof each === "number");
}

/** A few plain values, which fit on their list's line. */
export function isShortList(value: Plain): value is Plain[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= SHORT_LIST &&
    value.every((each) => !hasParts(each) && String(each).length <= SHORT_TEXT)
  );
}

export interface NumberRange {
  lowest: number;
  highest: number;
  average: number;
}

export function rangeOf(numbers: number[]): NumberRange {
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (const each of numbers) {
    lowest = Math.min(lowest, each);
    highest = Math.max(highest, each);
    sum += each;
  }
  return { lowest, highest, average: sum / numbers.length };
}

/** The numbers in order as an SVG path `width` by `height`: at each place, from its lowest to its highest. */
export function numbersPath(numbers: number[], width: number, height: number): string {
  const { lowest, highest } = rangeOf(numbers);
  const together = Math.ceil(numbers.length / width);
  const step = width / Math.ceil(numbers.length / together);
  const heightOf = (value: number) => (height - ((value - lowest) / (highest - lowest || 1)) * height).toFixed(1);
  const strokes: string[] = [];
  for (let at = 0; at < numbers.length; at += together) {
    const range = rangeOf(numbers.slice(at, at + together));
    const x = ((at / together) * step).toFixed(1);
    strokes.push(`M${x} ${heightOf(range.highest)}V${(Number(heightOf(range.lowest)) + 0.6).toFixed(1)}`);
  }
  return strokes.join("");
}

export interface Chain {
  names: string[];
  value: Plain;
}

/** Maps that each hold one map, as one line: config › environments › prod. */
export function chainOf(name: string, value: Plain): Chain {
  const names = [name];
  let at = value;
  while (names.length < CHAIN_MOST && isMap(at)) {
    const [only, ...others] = Object.entries(at);
    if (!only || others.length || !isMap(only[1]) || !Object.keys(only[1]).length) break;
    names.push(only[0]);
    at = only[1];
  }
  return { names, value: at };
}

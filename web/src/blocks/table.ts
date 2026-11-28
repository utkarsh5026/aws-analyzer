/** What a report's table does that isn't drawing: a cell's text, sorting by a header, a key's folder and name. */

import type { Cell, SortKind, TableBlock } from "./types";

/** Which column the rows are sorted by, and which way; null for the order the report gave. */
export type SortState = { column: number; descending: boolean } | null;

/** A cell as the text it shows (a status's word, a link's text). */
export function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "object") return cell.text;
  return String(cell);
}

/** Which way a column sorts first: largest, newest or A to Z (an age is newest when it's smallest). */
export function firstDescending(kind: SortKind | undefined): boolean {
  return kind === "number" || kind === "date";
}

/**
 * The sort after a click on a column's header: its first way, then the other way, then the report's own order, as
 * the notebook's tables sort.
 */
export function nextSort(state: SortState, column: number, kind: SortKind | undefined): SortState {
  const first = firstDescending(kind);
  if (state === null || state.column !== column) return { column, descending: first };
  if (state.descending === first) return { column, descending: !first };
  return null;
}

function compareValues(left: number | string, right: number | string): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
}

function sortValue(table: TableBlock, row: number, column: number): number | string | null {
  const value = table.sort_values[row]?.[column];
  if (value !== null && value !== undefined) return value;
  const text = cellText(table.rows[row]?.[column]).trim();
  return text === "" ? null : text;
}

/**
 * The rows' places in the order `state` sorts them (the report's order when it's null). Empty cells go last
 * either way, and rows that tie keep the report's order.
 */
export function sortedRows(table: TableBlock, state: SortState): number[] {
  const order = table.rows.map((_, index) => index);
  if (state === null) return order;
  const sign = state.descending ? -1 : 1;
  return order.sort((left, right) => {
    const a = sortValue(table, left, state.column);
    const b = sortValue(table, right, state.column);
    if (a === null && b === null) return left - right;
    if (a === null) return 1;
    if (b === null) return -1;
    return sign * compareValues(a, b) || left - right;
  });
}

/** A key or path as its folder (dimmed on the page) and its name: 'raw/2024/a.csv' -> 'raw/2024/', 'a.csv'. */
export function splitPath(path: string): { folder: string; name: string } {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const cut = trimmed.lastIndexOf("/") + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}

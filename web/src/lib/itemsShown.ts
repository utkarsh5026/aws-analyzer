/**
 * What the items read so far have in common, which an open one and the lists beside it leave out or say once: the start
 * of their keys, the attributes that never change, and whether they're a log's lines. Also how someone last looked at a
 * log, as a timeline or as a table, kept in the browser.
 */

import type { ItemRow } from "../api/dynamodb";
import { sharedStart } from "./itemKey";
import { type LogShape, logShape } from "./itemLog";
import { own } from "./payload/types";

export interface Among {
  /** How many items were read. */
  total: number;
  /** What every sort key starts with. */
  start: string;
  /** The attributes that hold the same value in every item. */
  same: string[];
  log: LogShape | null;
}

/** What rows have in common; `same` are the columns whose cells are alike, `keys` the table's own. */
export function among(rows: ItemRow[], keys: string[], same: string[]): Among {
  const named = keys.at(-1) ?? "";
  const wholeOf = (row: ItemRow | undefined, column: string) => JSON.stringify(own(row?.whole ?? {}, column));
  const isSameWhole = (column: string) =>
    rows.every((row) => !row.left_out.includes(column) && wholeOf(row, column) === wholeOf(rows[0], column));
  return {
    total: rows.length,
    start: sharedStart(rows.map((row) => own(row.cells, named)?.text ?? "")),
    same: same.filter(isSameWhole),
    log: logShape(rows, keys),
  };
}

export type LogView = "timeline" | "table";
const STORED_AS = "aa-ddb-log-view";

export function keptLogView(): LogView {
  try {
    return localStorage.getItem(STORED_AS) === "table" ? "table" : "timeline";
  } catch {
    return "timeline";
  }
}

export function keepLogView(view: LogView): void {
  try {
    localStorage.setItem(STORED_AS, view);
  } catch {
    return;
  }
}

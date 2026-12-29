/**
 * A request typed on a table's Overview, waiting for the Query tab to open and ask it: kept here rather than in
 * the address, so a reload doesn't ask (and pay for) it again. And, per table, whether the
 * model may see an attribute's values, which stays off until it's ticked.
 */

import type { WriterRequest } from "../../api/queryWriter";

/** A request left for a table's tab; with `isDraft` it's only put in the box, for the user to finish and send. */
interface Left {
  table: string;
  request: WriterRequest;
  isDraft: boolean;
}

let waiting: Left | null = null;

/** Leaves a request for the table's tab. */
export function leaveRequest(table: string, request: WriterRequest, isDraft = false): void {
  waiting = { table, request, isDraft };
}

/** The request left for a table, once. */
export function takeRequest(table: string): Left | null {
  if (waiting?.table !== table) return null;
  const left = waiting;
  waiting = null;
  return left;
}

function sharesKey(table: string): string {
  return `aa-qw-shares:${table}`;
}

/** Whether the model may see this table's values, as ticked before. */
export function sharesValues(table: string): boolean {
  try {
    return localStorage.getItem(sharesKey(table)) === "1";
  } catch {
    return false;
  }
}

export function keepShares(table: string, isShared: boolean): void {
  try {
    if (isShared) localStorage.setItem(sharesKey(table), "1");
    else localStorage.removeItem(sharesKey(table));
  } catch {
    return;
  }
}

/** A request that's only words, with the table's choice about its values. */
export function wordsRequest(table: string, words: string): WriterRequest {
  return { words, code: "", error: "", shares_values: sharesValues(table) };
}

/**
 * The Code tab's addresses: the server's (its package and one file, a search, a name, the lines worth marking) and
 * the tab's own, whose options say what it shows (file=, line=, q=, regex=, case=, symbol=, and editor= with beside= for the
 * full-window editor and its second file), so back, reload and a link come back to the same place.
 */

import { CODE_TAB, functionPage, LAMBDA } from "../../lib/pages";

export const REGEX_ON = "1";
export const CASE_ON = "1";
export const EDITOR_ON = "1";
const CODE_OPTIONS = ["file", "line", "q", "regex", "case", "symbol", "editor", "beside"];

function encoded(name: string): string {
  return encodeURIComponent(name);
}

function functionAddress(name: string): string {
  return `api/${LAMBDA}/functions/${encoded(name)}`;
}

/** The function's package and the text of `file` (the handler's file when it's ''). */
export function codeAddress(name: string, file: string): string {
  const query = file ? `?file=${encoded(file)}` : "";
  return `${functionAddress(name)}/code${query}`;
}

/** The lines of its own code that hold the address's search (q=, regex=, case=), in any case unless case= is on. */
export function searchAddress(name: string, args: Record<string, string>): string {
  const query = new URLSearchParams({
    q: args.q ?? "",
    regex: String(args.regex === REGEX_ON),
    match_case: String(args.case === CASE_ON),
  });
  return `${functionAddress(name)}/code/search?${query}`;
}

/** Where a Python name is defined and used. */
export function symbolAddress(name: string, symbol: string): string {
  return `${functionAddress(name)}/code/symbol?symbol=${encoded(symbol)}`;
}

/** The lines of its code worth marking: each AWS call, and each line a finding is about. */
export function marksAddress(name: string): string {
  return `${functionAddress(name)}/code/marks`;
}

/** Its errors of the last 24 hours, for the lines that failed. */
export function errorsAddress(name: string): string {
  return `${functionAddress(name)}/errors?since=24h`;
}

/** The tab's address with some of its options changed ('' drops one), the rest kept. */
export function codeRoute(name: string, args: Record<string, string>, change: Record<string, string>): string {
  const kept: Record<string, string> = {};
  for (const option of CODE_OPTIONS) {
    const value = option in change ? change[option] : args[option];
    if (value) kept[option] = value;
  }
  return functionPage(name, CODE_TAB, kept);
}

/** Moves the page to `route`. */
export function go(route: string): void {
  location.hash = route;
}

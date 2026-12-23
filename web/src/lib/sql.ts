/**
 * SQL in colour for Athena's pages (pure): a query cut into pieces, each with the `tok-*` class the page colours code
 * by, so a query's text is only ever drawn as text. It reads words, strings, numbers and comments, not grammar, which
 * is all that colouring needs, and it keeps every character.
 */

import type { Piece } from "./codeTree";

const PIECE_RE =
  /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*(?:'|$))|("[^"]*(?:"|$)|`[^`]*(?:`|$))|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w$]*)(?=\s*\()|([A-Za-z_][\w$]*)/g;

const KEYWORDS = new Set(
  (
    "add all alter and any array as asc between by case cast create cross current_date current_timestamp database " +
    "date delete desc describe distinct drop else end except exists external false first from full group having if in " +
    "inner insert intersect interval into is join last lateral left like limit location msck natural not null nulls " +
    "offset on or order outer over partition partitioned recursive repair right row rows select set show stored " +
    "table tables tblproperties then timestamp true try_cast union unnest update using values view when where with"
  ).split(" "),
);

function styleOf(match: RegExpExecArray): string {
  const isAfterDot = match.input[match.index - 1] === ".";
  const [, comment, text, quoted, number, called, word] = match;
  if (comment) return "tok-comment";
  if (text) return "tok-string";
  if (quoted) return "tok-propertyName";
  if (number) return "tok-number";
  const name = (called ?? word ?? "").toLowerCase();
  if (KEYWORDS.has(name) && !isAfterDot) return "tok-keyword";
  return called ? "tok-function" : "";
}

/** A query as pieces in colour; joined, they're the query as it was written. */
export function sqlPieces(sql: string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const match of sql.matchAll(PIECE_RE)) {
    if (match.index > at) pieces.push({ text: sql.slice(at, match.index), style: "" });
    pieces.push({ text: match[0], style: styleOf(match) });
    at = match.index + match[0].length;
  }
  if (at < sql.length) pieces.push({ text: sql.slice(at), style: "" });
  return pieces;
}

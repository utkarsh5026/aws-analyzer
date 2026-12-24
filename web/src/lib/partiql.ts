/**
 * A table's PartiQL tab, pure: what its address holds (the statement, its ? values and the item open), how many values
 * a statement needs, whether it asks by a key or reads the table, and statements to start from.
 */

import type { AccessPath } from "../api/dynamodb";
import { DYNAMODB } from "./tablePage";

/** What the tab shows: a statement, a text per ? in it, and the key of the item open ('' for none). */
export interface SqlView {
  statement: string;
  values: string[];
  item: string;
}

const QUOTED = /'(?:[^']|'')*'|"[^"]*"/g;
const SELECTS = /^\s*select\b/i;

function valuesOf(text: string): string[] {
  try {
    const read: unknown = JSON.parse(text);
    return Array.isArray(read) ? read.map(String) : [];
  } catch {
    return [];
  }
}

/** What an address asks the tab for. */
export function sqlViewOf(args: Record<string, string>): SqlView {
  return { statement: args.sql ?? "", values: args.values ? valuesOf(args.values) : [], item: args.item ?? "" };
}

/** What the server is asked for a page of a statement's items, `start` being the page before's `next`. */
export function sqlAddress(table: string, statement: string, values: string[], start = ""): string {
  const query = new URLSearchParams({ statement });
  if (values.length) query.set("values", JSON.stringify(values));
  if (start) query.set("start", start);
  return `api/${DYNAMODB}/partiql/${encodeURIComponent(table)}?${query}`;
}

/** How many ? a statement has outside its quotes: each needs a value. */
export function placeholders(statement: string): number {
  return statement.replace(QUOTED, "").split("?").length - 1;
}

/** The value boxes for a statement: as many as it has ?, keeping what was typed in the first ones. */
export function boxesFor(statement: string, values: string[]): string[] {
  return Array.from({ length: placeholders(statement) }, (_, at) => values[at] ?? "");
}

/** Why a statement can't run yet, in words; '' when it can. */
export function whyNotRun(statement: string, values: string[]): string {
  if (!statement.trim()) return "Write a SELECT first.";
  if (!SELECTS.test(statement)) return "Only a SELECT runs here: this page never changes a table.";
  const missing = boxesFor(statement, values).indexOf("");
  return missing < 0 ? "" : `Fill in value ${missing + 1}.`;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The table or index a statement reads, from its FROM "table"."index". */
function pathRead(statement: string, paths: AccessPath[]): AccessPath | undefined {
  const index = /\bfrom\s+(?:"[^"]+"|[\w-]+)\s*\.\s*"([^"]+)"/i.exec(statement)?.[1] ?? "";
  return paths.find((path) => path.index === index);
}

/** How a statement reads, as far as its text says: by a key (only what matches is read) or through the table. */
export interface Reading {
  isByKey: boolean;
  words: string;
}

/** Whether the statement asks for a partition key with = or IN; null when that can't be told (an OR, no FROM yet). */
export function readingOf(statement: string, paths: AccessPath[]): Reading | null {
  if (!SELECTS.test(statement) || !/\bfrom\b/i.test(statement)) return null;
  const path = pathRead(statement, paths);
  if (!path) return null;
  const [, where = ""] = statement.split(/\bwhere\b/i);
  const conditions = where.replace(/'(?:[^']|'')*'/g, "''");
  const key = escaped(path.partition_key);
  const isAsked = new RegExp(`(^|[^\\w."])"?${key}"?\\s*(=|in\\b)`, "i").test(conditions);
  if (isAsked && /\bor\b/i.test(conditions)) return null;
  const whole = path.index ? `the whole ${path.index} index` : "the whole table";
  if (isAsked)
    return { isByKey: true, words: `Asks by ${path.partition_key}, so it reads only the items with that key.` };
  return {
    isByKey: false,
    words: `No ${path.partition_key} = …, so it goes through ${whole}, and every item it reads is billed. More items reads on.`,
  };
}

/** A statement to start from, and what it's for. */
export interface Starter {
  label: string;
  statement: string;
}

/** A SELECT per way to ask for the table's items: one key's items on the table and on each index, then any item. */
export function startersFor(table: string, paths: AccessPath[]): Starter[] {
  const byKey = paths.map((path) => {
    const from = path.index ? `"${table}"."${path.index}"` : `"${table}"`;
    return {
      label: path.index ? `By ${path.partition_key}, on ${path.index}` : `By ${path.partition_key}`,
      statement: `SELECT *\nFROM ${from}\nWHERE "${path.partition_key}" = ?`,
    };
  });
  return [...byKey, { label: "Any items", statement: `SELECT *\nFROM "${table}"` }];
}

/**
 * The reads of a DynamoDB table that go through many items (counting them, an attribute's values, the largest ones), in
 * words and pure: how far each can go, what it would read and cost before it's started, and what it read once it's done.
 */

import type { PageTable, ReadFound } from "../api/dynamodb";
import { unitsWords } from "./tablePage";

/** An eventually consistent read unit covers this many bytes, which is how a scan reads. */
const BYTES_PER_UNIT = 8 * 1024;
const SMALL_COST = 0.01;
const FIRST_LIMIT = 10_000;
const MORE_LIMIT = 100_000;

/** How many items to go through: at most `limit`, or every one (undefined). */
export interface Reach {
  label: string;
  limit?: number;
}

function many(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

/** How far a read of a table this size can go: 10,000 items, 100,000, or every item; only what's less than all of it. */
export function reachesFor(items: number | null): Reach[] {
  const partial = [FIRST_LIMIT, MORE_LIMIT].filter((limit) => items === null || limit < items);
  return [
    ...partial.map((limit) => ({ label: `First ${limit.toLocaleString("en-US")}`, limit })),
    { label: "Every item" },
  ];
}

function costWords(cost: number | null): string {
  if (cost === null) return "";
  return cost >= SMALL_COST ? `about $${cost.toFixed(2)}` : "under a cent";
}

/**
 * What reading all of `sizeBytes` takes: 'about 52,310 items, 6,400 read units, under a cent'. A size DynamoDB hasn't
 * worked out yet (none, or 0) says nothing of units or cost, and with no items counted either, that it isn't known.
 */
export function wholeReadWords(table: PageTable, items: number | null, sizeBytes: number | null): string {
  const units = sizeBytes ? Math.ceil(sizeBytes / BYTES_PER_UNIT) : null;
  const cost = units === null || table.read_price === null ? null : units * table.read_price;
  const words = [
    items ? `about ${many(items, "item")}` : "",
    units === null ? "" : `${unitsWords(units)} read unit${units === 1 ? "" : "s"}`,
    costWords(cost),
  ]
    .filter(Boolean)
    .join(", ");
  return words || "DynamoDB hasn't said how many there are yet";
}

/** What a read went through: '46 items read, the whole table · 2 read units', '10,000 items read, until you stopped it'. */
export function foundWords(found: ReadFound): string {
  let reach = found.is_whole ? ", all there are" : ", the first ones";
  if (found.is_stopped) reach = ", until you stopped it";
  const units = `${unitsWords(found.read_units)} read unit${found.read_units === 1 ? "" : "s"}`;
  const cost = found.cost !== null && found.cost >= SMALL_COST ? ` · $${found.cost.toFixed(2)}` : "";
  return `${many(found.scanned, "item")} read${reach} · ${units}${cost}`;
}

/** The exact count in words: '408 items', '21 of 408 items match', 'at least 12,000 items' when it was stopped. */
export function countWordsOf(found: ReadFound, isFiltered: boolean): string {
  const least = found.is_stopped ? "at least " : "";
  if (!isFiltered) return `${least}${many(found.matched, "item")}`;
  const verb = found.matched === 1 ? "matches" : "match";
  return `${least}${found.matched.toLocaleString("en-US")} of ${many(found.scanned, "item")} ${verb}`;
}

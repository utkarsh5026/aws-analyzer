/**
 * The comparisons a DynamoDB form offers, as the groups of its menu: in words, each with its sign, and on the Query tab
 * grouped by what they read. A key answers `is`, `starts with` and the ranges; the rest are checked item by item.
 */

import type { ItemFilter } from "./tablePage";

/** One line of a menu: what it picks, in words, and a sign or a few words that tell it apart ('' for none). */
export interface MenuOption {
  value: string;
  words: string;
  sign: string;
}

export interface MenuGroup {
  /** What its options share; '' for a group set apart by a line alone. */
  title: string;
  options: MenuOption[];
}

const option = (value: string, words: string, sign = ""): MenuOption => ({ value, words, sign });

const IS = option("=", "is", "=");
const STARTS_WITH = option("begins_with", "starts with", "abc…");
const ISNT = option("!=", "isn't", "≠");
const CONTAINS = option("contains", "contains", "…abc…");
const RANGES = [
  option("<", "less than", "<"),
  option("<=", "at most", "≤"),
  option(">", "more than", ">"),
  option(">=", "at least", "≥"),
];
const PRESENCE = [option("exists", "is there"), option("not_exists", "is missing"), option("type", "is of type")];

export const KEY_GROUP = "Can go by a key";
export const ITEM_GROUP = "Checked item by item";

/** The Query tab's comparisons, by what each one reads. */
export const ASK_COMPARISONS: MenuGroup[] = [
  { title: KEY_GROUP, options: [IS, STARTS_WITH, ...RANGES] },
  { title: ITEM_GROUP, options: [ISNT, CONTAINS, ...PRESENCE] },
];

/** The Items tab's filters: all of them are checked after the read, so nothing is said about keys. */
export const FILTER_COMPARISONS: MenuGroup[] = [
  { title: "", options: [IS, ISNT, STARTS_WITH, CONTAINS] },
  { title: "", options: RANGES },
  { title: "", options: PRESENCE },
];

/** How a sort key can be narrowed. */
export const SORT_COMPARISONS: MenuGroup[] = [
  { title: "", options: [IS, STARTS_WITH] },
  {
    title: "",
    options: [
      option("<", "before", "<"),
      option("<=", "up to", "≤"),
      option(">", "after", ">"),
      option(">=", "from", "≥"),
    ],
  },
];

const RANGE_SIGNS = new Set([STARTS_WITH, ...RANGES].map((each) => each.value));

/** What asking with a comparison reads, in a sentence. */
export function comparisonReads(op: ItemFilter["op"]): string {
  if (op === IS.value) return "Reads only the matching items when the field is a partition key.";
  if (RANGE_SIGNS.has(op)) {
    return "Reads only the matching items when the field is a sort key and its partition key is given too.";
  }
  return "No key can answer this alone: DynamoDB reads the items first, then leaves out the rest.";
}

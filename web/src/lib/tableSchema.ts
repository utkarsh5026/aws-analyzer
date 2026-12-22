/**
 * A table's Schema tab, pure: what its address holds (the sample's size, the kind of item and the attribute picked),
 * which attributes the list shows, and the links from an attribute to the items it's about.
 */

import type { ItemKind, SchemaAttribute, SchemaPage } from "../api/dynamodb";
import { type ItemFilter, itemsRoute, NO_QUERY, SCHEMA_TAB, tablePage } from "./tablePage";

export const SAMPLE_SIZES = [200, 1_000, 5_000];
export const USUAL_SAMPLE = 1_000;
const MOST_SAMPLED = 10_000;
const WHOLE = 1;
const PERCENT = 100;
const NULL_TYPE = "NULL";
const COMMON_SHARE = 0.15;
/** What the server ends a value it cut short with. */
export const CUT_MARK = "…";

/** What the tab shows, as its address holds it: `kind` and `attribute` are '' when none is picked. */
export interface SchemaView {
  sample: number;
  kind: string;
  attribute: string;
}

/** Which attributes to list: those whose name holds `text`, of one sort. */
export interface AttributeFilter {
  text: string;
  sort: AttributeSort;
}

export type AttributeSort = "all" | "mixed" | "patchy" | "empty";

export const ATTRIBUTE_SORTS: { key: AttributeSort; label: string; about: string }[] = [
  { key: "all", label: "All", about: "Every attribute" },
  { key: "mixed", label: "Mixed types", about: "Holding more than one type, so a filter misses some of the items" },
  { key: "patchy", label: "Sometimes missing", about: "Missing from some items of a kind that usually has them" },
  { key: "empty", label: "Empty texts", about: "Holding an empty text in some items" },
];

/** What an address asks the Schema tab for. */
export function schemaViewOf(args: Record<string, string>): SchemaView {
  const asked = Number(args.n);
  const isSample = Number.isInteger(asked) && asked > 0 && asked <= MOST_SAMPLED;
  return { sample: isSample ? asked : USUAL_SAMPLE, kind: args.kind ?? "", attribute: args.attr ?? "" };
}

/** The Schema tab's address for what it shows. */
export function schemaRoute(table: string, view: SchemaView): string {
  return tablePage(table, SCHEMA_TAB, {
    n: view.sample === USUAL_SAMPLE ? "" : String(view.sample),
    kind: view.kind,
    attr: view.attribute,
  });
}

/** What the server is asked for a sample of this size. */
export function schemaAddress(table: string, sample: number): string {
  return `api/dynamodb/schema/${encodeURIComponent(table)}?n=${sample}`;
}

/** The sizes offered, with the one asked for by an address among them. */
export function sampleSizes(sample: number): number[] {
  return [...new Set([...SAMPLE_SIZES, sample])].sort((a, b) => a - b);
}

/** An attribute's types besides null, the most common first. */
export function realTypes(attribute: SchemaAttribute): SchemaAttribute["types"] {
  return attribute.types.filter((type) => type.code !== NULL_TYPE);
}

export function isMixed(attribute: SchemaAttribute): boolean {
  return realTypes(attribute).length > 1;
}

/** Whether a kind of item has the attribute in some of its items but not in all. */
export function isPatchy(attribute: SchemaAttribute, kinds: ItemKind[]): boolean {
  return kinds.some((kind, at) => {
    const held = attribute.by_kind[at] ?? 0;
    return held > 0 && held < kind.items;
  });
}

function isOfSort(attribute: SchemaAttribute, sort: AttributeSort, kinds: ItemKind[]): boolean {
  if (sort === "mixed") return isMixed(attribute);
  if (sort === "patchy") return isPatchy(attribute, kinds);
  return sort === "all" || attribute.empty > 0;
}

/** The attributes the list shows: of the kind of item picked (`kind`, a label or ''), the sort and the text. */
export function shownAttributes(page: SchemaPage, kind: string, filter: AttributeFilter): SchemaAttribute[] {
  const at = page.kinds.findIndex((each) => each.label === kind);
  const text = filter.text.trim().toLowerCase();
  return page.attributes.filter(
    (attribute) =>
      (at < 0 || (attribute.by_kind[at] ?? 0) > 0) &&
      isOfSort(attribute, filter.sort, page.kinds) &&
      attribute.path.toLowerCase().includes(text),
  );
}

/** How many attributes are of each sort, for the chips. */
export function sortCounts(page: SchemaPage): Record<AttributeSort, number> {
  const count = (sort: AttributeSort) => page.attributes.filter((each) => isOfSort(each, sort, page.kinds)).length;
  return { all: count("all"), mixed: count("mixed"), patchy: count("patchy"), empty: count("empty") };
}

/** 1 -> 'all', 0.9973 -> '99%' (never 100% unless it's all of them), 0.004 -> '<1%', 0 -> ''. */
export function shareWords(share: number): string {
  if (share >= WHOLE) return "all";
  if (share <= 0) return "";
  const percent = Math.floor(share * PERCENT);
  return percent ? `${percent}%` : "<1%";
}

/** The Items tab on the items of a kind, or null for a kind no condition finds. */
export function kindRoute(table: string, kind: ItemKind): string | null {
  return kind.conditions.length ? itemsRoute(table, { ...NO_QUERY, filters: kind.conditions }) : null;
}

export interface ItemsLink {
  label: string;
  href: string;
}

/**
 * Where an attribute's odd items are: those holding a type that isn't its usual one, and, when some items of a kind
 * lack it, those of that kind without it.
 */
export function oddItemLinks(table: string, attribute: SchemaAttribute, kinds: ItemKind[]): ItemsLink[] {
  const to = (filters: ItemFilter[]) => itemsRoute(table, { ...NO_QUERY, filters });
  const [, ...odd] = realTypes(attribute);
  const links = odd.map((type) => ({
    label: `Where it's a ${type.name} (${type.items.toLocaleString("en-US")})`,
    href: to([{ attribute: attribute.path, op: "type", value: type.code }]),
  }));
  kinds.forEach((kind, at) => {
    const held = attribute.by_kind[at] ?? 0;
    const isFindable = kinds.length === 1 || kind.conditions.length > 0;
    if (!held || held === kind.items || !isFindable) return;
    const where = kinds.length === 1 ? "Items without it" : `${kind.label} without it`;
    links.push({
      label: `${where} (${(kind.items - held).toLocaleString("en-US")})`,
      href: to([...kind.conditions, { attribute: attribute.path, op: "not_exists", value: "" }]),
    });
  });
  return links;
}

/** '4 different values', 'all different', '10,000+ different values'. */
export function distinctWords(attribute: SchemaAttribute): string {
  const { distinct, items } = attribute;
  if (attribute.is_distinct_capped) return `${distinct.toLocaleString("en-US")}+ different values`;
  if (items === 1) return "one value";
  if (distinct === 1) return "always the same value";
  return distinct === items ? "all different" : `${distinct.toLocaleString("en-US")} different values`;
}

/** Whether a few values make up enough of an attribute to draw their shares (a status, not an ID). */
export function hasCommonValues(attribute: SchemaAttribute): boolean {
  const [commonest] = attribute.values;
  return attribute.items > 1 && commonest !== undefined && commonest.items / attribute.items >= COMMON_SHARE;
}

/** What an attribute without common values holds, in a line: what its numbers span, or an example of its texts. */
export function valuesWords(attribute: SchemaAttribute): string {
  const [example] = attribute.examples;
  const isShortText = realTypes(attribute)[0]?.code === "S" && example !== undefined && !example.endsWith(CUT_MARK);
  return isShortText ? `${distinctWords(attribute)}, like ${example}` : attribute.span || (example ?? "");
}

/** What was read, in words: '408 items, the whole table', '1,000 of about 52,310 items'. */
export function sampleWords(page: Pick<SchemaPage, "sampled" | "items_about" | "is_whole">): string {
  const sampled = page.sampled.toLocaleString("en-US");
  if (page.is_whole) return `${sampled} item${page.sampled === 1 ? "" : "s"}, the whole table`;
  if (page.items_about && page.items_about > page.sampled)
    return `${sampled} of about ${page.items_about.toLocaleString("en-US")} items, spread across the table`;
  return `${sampled} items, spread across the table`;
}

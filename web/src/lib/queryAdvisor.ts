/**
 * The Query tab's Pick fields side, pure: what its address asks (what's known about the items, their order and how many),
 * the fields and examples it offers from a few of the table's items, and the answer as a query like the agent's
 * (QueryDraft), with what it takes beside reading the whole table.
 */

import type { AccessPath, AdvicePage, AdvisedWay, IndexIdea, ItemsPage } from "../api/dynamodb";
import type { QueryDraft, QueryStep } from "../api/queryWriter";
import { monthlyMoney } from "./functionList";
import {
  DYNAMODB,
  FILTER_OPERATORS,
  filtersOf,
  filtersText,
  type ItemFilter,
  type ItemsQuery,
  itemsRoute,
  NO_QUERY,
  QUERY_TAB,
  tablePage,
  takesValue,
  unitsWords,
} from "./tablePage";

const SMALLEST_SHOWN = 0.01;
const WORTH_SAYING = 2;

/** What the tab asks: `order` '' for any order, `count` '' for all of them. */
export interface AdviceNeed {
  known: ItemFilter[];
  order: string;
  isDescending: boolean;
  count: string;
}

/** What an address asks the tab. */
export function needOf(args: Record<string, string>): AdviceNeed {
  return {
    known: filtersOf(args.known ?? ""),
    order: args.order ?? "",
    isDescending: args.desc === "1",
    count: /^\d+$/.test(args.first ?? "") ? (args.first as string) : "",
  };
}

/** The need without rows left empty, and with its names trimmed. */
export function finishedNeed(need: AdviceNeed): AdviceNeed {
  const known = need.known
    .map((each) => ({ ...each, attribute: each.attribute.trim() }))
    .filter((each) => each.attribute || each.value);
  return { ...need, known, order: need.order.trim(), count: need.count.trim() };
}

/** Why the advisor can't answer yet, in words; '' when it can. */
export function whyNoAdvice(need: AdviceNeed): string {
  const { known, count } = finishedNeed(need);
  if (!known.length) return "Say one thing you know about the items, with an example value.";
  const unnamed = known.find((each) => !each.attribute);
  if (unnamed) return `Which attribute is ${unnamed.value}?`;
  const unvalued = known.find((each) => takesValue(each.op) && !each.value);
  if (unvalued) return `Give an example value for ${unvalued.attribute}.`;
  return count && !/^[1-9]\d*$/.test(count) ? "How many is a whole number, or empty for all of them." : "";
}

/** The tab's address for a need. */
export function advisorRoute(table: string, need: AdviceNeed): string {
  return tablePage(table, QUERY_TAB, {
    mode: "fields",
    known: filtersText(need.known),
    order: need.order,
    desc: need.order && need.isDescending ? "1" : "",
    first: need.count,
  });
}

/** What the server is asked for a need. */
export function adviceAddress(table: string, need: AdviceNeed): string {
  const asked = {
    known: filtersText(need.known),
    order: need.order,
    descending: need.order && need.isDescending ? "true" : "",
    count: need.count,
  };
  const text = new URLSearchParams(Object.entries(asked).filter(([, value]) => value !== ""));
  return `api/${DYNAMODB}/advice/${encodeURIComponent(table)}?${text}`;
}

/** What a way reads, as the Items tab asks it. */
export function wayQuery({ asked }: AdvisedWay): ItemsQuery {
  const { index, partition, op, sort, descending, where } = asked;
  return { index, partition, op, sort, isDescending: descending, isSpread: false, filters: filtersOf(where) };
}

/** The Items tab reading what a way reads. */
export function wayRoute(table: string, way: AdvisedWay): string {
  return itemsRoute(table, wayQuery(way));
}

/** A field to pick: one of the table's attributes, whether a key goes by it, and a value it has ('' for none to show). */
export interface FieldChoice {
  name: string;
  isKey: boolean;
  example: string;
}

const EXAMPLE_TYPES = new Set(["S", "N"]);
const LONGEST_EXAMPLE = 48;

/** A value of the attribute in the items read that can be typed as it is; '' without one. */
function exampleOf(name: string, seen: ItemsPage | null): string {
  const cells = (seen?.rows ?? []).map((row) => row.cells[name]);
  const cell = cells.find((each) => each && EXAMPLE_TYPES.has(each.type) && each.text.length <= LONGEST_EXAMPLE);
  return cell && cell.text !== '""' ? cell.text : "";
}

/** The fields to pick from: what the keys go by, then what a few of the table's items have. */
export function fieldChoices(paths: AccessPath[], seen: ItemsPage | null): FieldChoice[] {
  const keys = new Set(paths.flatMap((path) => [path.partition_key, path.sort_key]).filter(Boolean));
  const names = new Set([...keys, ...(seen?.columns ?? [])]);
  return [...names].map((name) => ({ name, isKey: keys.has(name), example: exampleOf(name, seen) }));
}

/** The address of a few items from across the table, which the fields to pick are read from. */
export const SEEN_QUERY: ItemsQuery = { ...NO_QUERY, isSpread: true };

const EXAMPLE_COUNT = "20";
const FEW_LETTERS = 24;
const SAYS_SOMETHING = /[a-z]/i;

/** Needs worth trying, with real values: one for each key, then one on a field no key goes by. */
export function exampleNeeds(paths: AccessPath[], fields: FieldChoice[]): AdviceNeed[] {
  const exampleFor = new Map(fields.map((field) => [field.name, field.example]));
  const isEqual = (attribute: string) => [{ attribute, op: "=", value: exampleFor.get(attribute) ?? "" }];
  const byKey = [...paths]
    .sort((one, other) => Number(!one.index) - Number(!other.index))
    .map((path) => ({
      known: isEqual(path.partition_key),
      order: path.index ? path.sort_key : "",
      isDescending: Boolean(path.index && path.sort_key),
      count: path.index && path.sort_key ? EXAMPLE_COUNT : "",
    }));
  const other = fields.find(
    (field) => !field.isKey && SAYS_SOMETHING.test(field.example) && field.example.length <= FEW_LETTERS,
  );
  const without = other ? [{ known: isEqual(other.name), order: "", isDescending: false, count: "" }] : [];
  return [...byKey.slice(0, 2), ...without].filter((need) => !whyNoAdvice(need));
}

/** A need in words: '20 items where status is failed, by created, highest or newest first'. */
export function needWords(need: AdviceNeed): string {
  const { known, order, isDescending, count } = finishedNeed(need);
  const conditions = known.map(({ attribute, op, value }) =>
    [attribute, FILTER_OPERATORS[op] ?? op, takesValue(op) ? value : ""].filter(Boolean).join(" "),
  );
  const many = count ? `${count} item${count === "1" ? "" : "s"}` : "All items";
  const ordered = order ? `, by ${order}, ${isDescending ? "highest or newest" : "lowest"} first` : "";
  return `${many} where ${conditions.join(" and ")}${ordered}`;
}

/** How many items the way stops at: DynamoDB can only when they come in order and nothing is left out after the read. */
function stopsAt(way: AdvisedWay, need: AdviceNeed): number {
  const isExact = way.kind === "query" && way.is_ordered && !way.filters.length && !way.in_code.length;
  return isExact ? Number(need.count) || 0 : 0;
}

/** A way as one read of a query; `unitPrice` is null on provisioned capacity. */
function stepOf(way: AdvisedWay, advice: AdvicePage, table: string, need: AdviceNeed, unitPrice: number | null) {
  const tried = way.measured ?? { items: 0, scanned: 0, read_units: 0, is_partial: false };
  const wholeUnits = way.kind === "scan" && tried.is_partial ? advice.scan_units : null;
  const step: QueryStep = {
    read: 0,
    why: "",
    operation: way.kind,
    table,
    index: way.index,
    by: way.keys.join(" and "),
    filter: way.filters.join(" and "),
    attributes: "",
    limit: stopsAt(way, need),
    descending: way.asked.descending,
    found: tried.items,
    examined: tried.scanned,
    read_units: tried.read_units,
    is_partial: tried.is_partial,
    whole_units: wholeUnits,
    cost: unitPrice === null ? null : (wholeUnits ?? tried.read_units) * unitPrice,
    notes: [],
    snippets: way.snippets,
  };
  return step;
}

/** The best way as a query like the ones the agent writes, so both are read the same way. */
export function adviceDraft(
  advice: AdvicePage,
  table: string,
  need: AdviceNeed,
  unitPrice: number | null,
): QueryDraft | null {
  const [best] = advice.ways;
  if (!best) return null;
  return {
    title: advice.verdict.headline,
    summary: advice.verdict.detail,
    steps: [stepOf(best, advice, table, need, unitPrice)],
    program: "",
    problems: [],
    changes: [],
    cautions: [...best.notes, ...(advice.no_index ? [advice.no_index] : [])],
    index: advice.index,
  };
}

/** Whether the index is the answer, rather than the read shown until it's there. */
export function needsIndex(advice: AdvicePage): boolean {
  return advice.ways[0]?.kind === "scan" && advice.verdict.tone === "warn" && advice.index !== null;
}

/** What trying a way took: 'read 15 items to find 3', 'more than 1,000 items read'. */
export function triedWords(way: AdvisedWay): string {
  const tried = way.measured;
  if (!tried) return "not tried";
  const read = `${tried.scanned.toLocaleString("en-US")} item${tried.scanned === 1 ? "" : "s"}`;
  if (tried.is_partial) return `stopped after ${read}, so the whole read takes more`;
  if (tried.items === tried.scanned) return `${read} read, all of them wanted`;
  return `${read} read to find ${tried.items.toLocaleString("en-US")}`;
}

/** How many times more a scan reads than the way: '3,200× less than a scan'; '' when it isn't known or isn't much. */
export function comparedWords(way: AdvisedWay, advice: AdvicePage): string {
  const units = way.measured?.read_units;
  if (!units || way.measured?.is_partial || !advice.scan_units) return "";
  const times = advice.scan_units / units;
  return times >= WORTH_SAYING ? `${unitsWords(Math.round(times))}× less than reading the whole table` : "";
}

/** A one-off amount: 'under $0.01', '$3.20'. */
export function smallMoney(amount: number): string {
  return amount < SMALLEST_SHOWN ? "under $0.01" : `$${amount.toFixed(2)}`;
}

/** What an index would cost, in a sentence, saying when its writes aren't in it. */
export function indexCostWords(idea: IndexIdea): string {
  const writes = idea.writes_monthly;
  const amount = idea.storage_monthly + (writes ?? 0);
  const total = amount < SMALLEST_SHOWN ? "Under $0.01" : `About ${monthlyMoney(amount)}`;
  const building = idea.build_cost ? `, and ${smallMoney(idea.build_cost)} once to build it` : "";
  const left = writes === null ? ", without its writes, since CloudWatch couldn't be read" : "";
  return `${total} a month${building}${left}.`;
}

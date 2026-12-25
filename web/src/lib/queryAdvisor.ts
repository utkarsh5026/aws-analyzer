/**
 * A table's Query advisor tab, pure: what its address asks (what's known about the items, their order and how many),
 * where a way goes on the Items tab, and the words that say what a way takes beside reading the whole table.
 */

import type { AdvicePage, AdvisedWay, IndexIdea } from "../api/dynamodb";
import { monthlyMoney } from "./functionList";
import {
  ADVISOR_TAB,
  DYNAMODB,
  filtersOf,
  filtersText,
  type ItemFilter,
  itemsRoute,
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
  return tablePage(table, ADVISOR_TAB, {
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

/** The Items tab reading what a way reads. */
export function wayRoute(table: string, way: AdvisedWay): string {
  const { index, partition, op, sort, descending, where } = way.asked;
  return itemsRoute(table, {
    index,
    partition,
    op,
    sort,
    isDescending: descending,
    isSpread: false,
    filters: filtersOf(where),
  });
}

/** 'Get on the table', 'Query on by-status', 'Scan of the whole table'. */
export function wayName(way: AdvisedWay): string {
  if (way.kind === "scan") return "Scan of the whole table";
  return `${way.kind === "get" ? "Get" : "Query"} on ${way.index || "the table"}`;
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

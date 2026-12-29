/**
 * A DynamoDB table's own page (`#/dynamodb/@table/orders`): its tabs, what its Items tab asks for as the address holds
 * it (an index, a partition key, a sort key condition, filters, the item open), where a call in a report goes on it
 * (query('orders', 'USER#1') -> those items), and the words it says keys and times in.
 */

import type { AccessPath, TablePage, TableUsage } from "../api/dynamodb";
import type { Action } from "../blocks/types";
import { type DayWindow, dayLimits, dayQuery, inDays, isUsual, lastDays, shortDays } from "./dayWindow";
import type { Home } from "./links";
import { pageRoute } from "./route";

export const DYNAMODB = "dynamodb";
/** The days the table list and a table's Overview can read. */
export const DAY_LIMITS = dayLimits("rolling", 1, 30);

/** The window where there's room for two words: '24 h' for the usual one, '7 days', 'to Nov 9'. */
export function shortWindow(window: DayWindow): string {
  return isUsual(window, DAY_LIMITS) ? "24 h" : shortDays(window);
}

/** The window as a sentence says it: 'the last 24 hours', 'the last 7 days', 'the 7 days to Nov 9'. */
export function lastWindow(window: DayWindow): string {
  return isUsual(window, DAY_LIMITS) ? "the last 24 hours" : lastDays(window);
}
export const TABLE_KIND = "table";
export const OVERVIEW_TAB = "overview";
export const ITEMS_TAB = "items";
export const SCHEMA_TAB = "schema";
export const PARTIQL_TAB = "partiql";
export const ADVISOR_TAB = "advisor";
export const WRITER_TAB = "writer";

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;
const MS = 1000;
const NUMBER_LIKE = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const BOOLEAN_LIKE = /^(true|false)$/i;

export interface TableTab {
  key: string;
  label: string;
  about: string;
  shows: string[];
  reads: string;
}

export const TABLE_TABS: TableTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is this table healthy, and how can I ask it for items?",
    shows: ["Its keys and indexes, and what each lets you ask", "What to fix first", "Reads, writes and cost"],
    reads: "DynamoDB's settings for the table and CloudWatch's numbers, never an item",
  },
  {
    key: ITEMS_TAB,
    label: "Items",
    about: "What's in the table?",
    shows: [
      "Its items, 50 at a time, from the start or spread across it",
      "Items by partition key, on the table or an index",
      "One item whole, with a click",
      "How many there are exactly",
    ],
    reads: "Query or Scan, which use the table's read units",
  },
  {
    key: WRITER_TAB,
    label: "Query writer",
    about: "Can I just say what I want?",
    shows: [
      "The query for what you ask in plain words, tried on the table",
      "Its code in Python, AWS CLI or JavaScript",
      "What's wrong with a query of yours, and one that works",
      "Why it's built this way, and a cheaper one when you ask",
    ],
    reads:
      "the table's structure and a sample of items' shapes, then a short try of each query. The model never sees an item",
  },
  {
    key: ADVISOR_TAB,
    label: "Query advisor",
    about: "How should my code ask for the items it needs?",
    shows: [
      "The key or index that reads the least, tried on your example",
      "What it costs beside reading the whole table",
      "The index to add when no key fits, and its cost",
      "The code: Python, AWS CLI or JavaScript",
    ],
    reads: "up to about 1 MB of items for each way it tries, which uses the table's read units",
  },
  {
    key: SCHEMA_TAB,
    label: "Schema",
    about: "What do its items look like?",
    shows: [
      "The kinds of item in it, and which attributes each has",
      "How often each value of an attribute occurs",
      "The largest items",
      "What looks off",
    ],
    reads: "a sample of items, which uses the table's read units",
  },
  {
    key: PARTIQL_TAB,
    label: "PartiQL",
    about: "Can I ask in SQL?",
    shows: [
      "A SELECT you write, with ? for values",
      "Whether it asks by a key or reads the table",
      "One item whole, with a click",
    ],
    reads: "PartiQL SELECT, which uses the table's read units; nothing that writes is sent",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function tableTabOf(args: Record<string, string>): TableTab {
  return TABLE_TABS.find((tab) => tab.key === args.tab) ?? (TABLE_TABS[0] as TableTab);
}

/** A table's page, on a tab (the Overview when ''), with options for it. */
export function tablePage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(DYNAMODB, TABLE_KIND, name, tab && tab !== OVERVIEW_TAB ? { tab, ...options } : options);
}

/** GET /api/dynamodb/tables/<table>, its traffic over `days`; a later reading asks for it anew. */
export function tableAddress(name: string, days: DayWindow, readings = 0): string {
  const query = new URLSearchParams(dayQuery(days));
  if (readings) {
    query.set("refresh", "true");
    query.set("n", String(readings));
  }
  return `api/${DYNAMODB}/tables/${encodeURIComponent(name)}?${query}`;
}

/** One condition on an attribute that isn't part of the key asked by. */
export interface ItemFilter {
  attribute: string;
  op: string;
  value: string;
}

/** What the Items tab asks for: `partition` '' reads from the start, or, with `isSpread`, a few items from each part. */
export interface ItemsQuery {
  index: string;
  partition: string;
  op: string;
  sort: string;
  isDescending: boolean;
  isSpread: boolean;
  filters: ItemFilter[];
}

export const NO_QUERY: ItemsQuery = {
  index: "",
  partition: "",
  op: "=",
  sort: "",
  isDescending: false,
  isSpread: false,
  filters: [],
};

/** How a sort key can be narrowed, in words. */
export const SORT_OPERATORS: Record<string, string> = {
  "=": "is",
  begins_with: "starts with",
  "<": "before (<)",
  "<=": "up to (≤)",
  ">": "after (>)",
  ">=": "from (≥)",
};

/** How a filter can compare, in words. */
export const FILTER_OPERATORS: Record<string, string> = {
  "=": "is",
  "!=": "isn't",
  contains: "contains",
  begins_with: "starts with",
  "<": "<",
  "<=": "≤",
  ">": ">",
  ">=": "≥",
  type: "is of type",
  exists: "is there",
  not_exists: "is missing",
};

const TAKES_NO_VALUE = new Set(["exists", "not_exists"]);

/** Whether a comparison needs something to compare with ("is there" doesn't). */
export function takesValue(op: string): boolean {
  return !TAKES_NO_VALUE.has(op);
}

export function filtersOf(text: string): ItemFilter[] {
  try {
    const read: unknown = JSON.parse(text);
    if (!Array.isArray(read)) return [];
    return read
      .filter((each) => Array.isArray(each) && each.length === 3)
      .map(([attribute, op, value]) => ({ attribute: String(attribute), op: String(op), value: String(value) }));
  } catch {
    return [];
  }
}

/** Filters as the address and the server take them: JSON, '' without any. */
export function filtersText(filters: ItemFilter[]): string {
  return filters.length ? JSON.stringify(filters.map(({ attribute, op, value }) => [attribute, op, value])) : "";
}

/** What an address asks the Items tab for. */
export function itemsQueryOf(args: Record<string, string>): ItemsQuery {
  return {
    index: args.index ?? "",
    partition: args.pk ?? "",
    op: args.op && args.op in SORT_OPERATORS ? args.op : "=",
    sort: args.sk ?? "",
    isDescending: args.desc === "1",
    isSpread: args.spread === "1" && !args.pk,
    filters: filtersOf(args.where ?? ""),
  };
}

/** The Items tab's address for what it asks, with the item open in it (`item`, its key) when there's one. */
export function itemsRoute(table: string, query: ItemsQuery, item = ""): string {
  const isNarrowed = query.partition !== "" && query.sort !== "";
  return tablePage(table, ITEMS_TAB, {
    index: query.index,
    pk: query.partition,
    op: isNarrowed && query.op !== "=" ? query.op : "",
    sk: isNarrowed ? query.sort : "",
    desc: query.partition && query.isDescending ? "1" : "",
    spread: query.isSpread && !query.partition ? "1" : "",
    where: filtersText(query.filters),
    item,
  });
}

/** What the server is asked for a page of items, `start` being the page before's `next`. */
export function itemsAddress(table: string, query: ItemsQuery, start = ""): string {
  const asked = {
    index: query.index,
    partition: query.partition,
    op: query.sort ? query.op : "",
    sort: query.sort,
    descending: query.isDescending ? "true" : "",
    where: filtersText(query.filters),
    spread: query.isSpread && !query.partition ? "true" : "",
    start,
  };
  const text = new URLSearchParams(Object.entries(asked).filter(([, value]) => value !== "")).toString();
  return `api/${DYNAMODB}/items/${encodeURIComponent(table)}${text ? `?${text}` : ""}`;
}

/** What the server is asked for one item, by the key its row carries. */
export function itemAddress(table: string, key: string): string {
  return `api/${DYNAMODB}/item/${encodeURIComponent(table)}?${new URLSearchParams({ key })}`;
}

/** Text a filter reads back as text: "42" -> "'42'", since a bare 42 could be a number. */
function filterValue(value: unknown): string {
  const text = String(value);
  const couldBeOther = NUMBER_LIKE.test(text) || BOOLEAN_LIKE.test(text);
  return typeof value === "string" && couldBeOther ? `'${text}'` : text;
}

function isSimple(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function filterOf(attribute: string, condition: unknown): ItemFilter | null {
  if (isSimple(condition)) return { attribute, op: "=", value: filterValue(condition) };
  if (!Array.isArray(condition)) return null;
  const [op, value, ...more] = condition;
  if (typeof op !== "string" || !(op in FILTER_OPERATORS) || more.length) return null;
  if (!takesValue(op)) return { attribute, op, value: "" };
  return isSimple(value) ? { attribute, op, value: op === "begins_with" ? String(value) : filterValue(value) } : null;
}

/** where={'status': 'failed', 'total': ('>', 300)} as the tab's filters, or null for a condition it can't hold. */
function filtersOfWhere(where: unknown): ItemFilter[] | null {
  if (where === undefined || where === null) return [];
  if (typeof where !== "object" || Array.isArray(where)) return null;
  const filters = Object.entries(where).map(([attribute, condition]) => filterOf(attribute, condition));
  return filters.every((each) => each !== null) ? (filters as ItemFilter[]) : null;
}

function sortOf(sort: unknown): { op: string; sort: string } | null {
  if (sort === undefined || sort === null) return { op: "=", sort: "" };
  if (isSimple(sort)) return { op: "=", sort: String(sort) };
  if (!Array.isArray(sort) || sort.length !== 2) return null;
  const [op, value] = sort;
  return typeof op === "string" && op in SORT_OPERATORS && isSimple(value) ? { op, sort: String(value) } : null;
}

function itemsRouteOf(table: string, action: Action): string | null {
  const [, partition, positionalSort] = action.args ?? [];
  const kwargs = action.kwargs ?? {};
  const filters = filtersOfWhere(kwargs.where);
  const sort = sortOf(positionalSort ?? kwargs.sort);
  if (READS_THE_TABLE.has(action.command ?? ""))
    return filters
      ? itemsRoute(table, { ...NO_QUERY, index: indexOf(kwargs), isSpread: action.command === "sample", filters })
      : null;
  if (!isSimple(partition) || !filters || !sort) return null;
  return itemsRoute(table, {
    index: indexOf(kwargs),
    partition: String(partition),
    ...sort,
    isDescending: kwargs.descending === true,
    isSpread: false,
    filters,
  });
}

function indexOf(kwargs: Record<string, unknown>): string {
  return typeof kwargs.index === "string" ? kwargs.index : "";
}

/** schema('orders', 5000) -> the Schema tab on that sample; null with options the tab hasn't got. */
function schemaRouteOf(table: string, action: Action): string | null {
  const { n: named, table: _table, ...others } = action.kwargs ?? {};
  if (Object.keys(others).length) return null;
  const sample = action.args?.[1] ?? named;
  return tablePage(table, SCHEMA_TAB, typeof sample === "number" ? { n: String(sample) } : {});
}

/** value_counts('orders', 'status') and largest('orders') -> the Schema tab; null when they read only some of the items. */
function countingRouteOf(table: string, action: Action): string | null {
  const { where, index, attribute: named } = action.kwargs ?? {};
  if (where || index) return null;
  if (action.command === "largest") return tablePage(table, SCHEMA_TAB);
  const attribute = action.args?.[1] ?? named;
  return typeof attribute === "string" ? tablePage(table, SCHEMA_TAB, { attr: attribute }) : null;
}

const SQL_TABLE = /\bfrom\s+(?:"([^"]+)"|([\w.-]+))/i;

/** The PartiQL tab with a statement in it, its ? values as they're typed in their boxes. */
export function partiqlRoute(table: string, statement: string, values: string[] = [], item = ""): string {
  return tablePage(table, PARTIQL_TAB, {
    sql: statement,
    values: values.length ? JSON.stringify(values) : "",
    item,
  });
}

/** sql('SELECT * FROM "orders" WHERE pk = ?', 'USER#1') -> the PartiQL tab of the table it reads, with its values. */
function sqlRouteOf(action: Action): string | null {
  const [positional, ...values] = action.args ?? [];
  const statement = positional ?? action.kwargs?.statement;
  if (typeof statement !== "string") return null;
  const [, quoted, bare] = SQL_TABLE.exec(statement) ?? [];
  const table = quoted ?? bare;
  return table ? partiqlRoute(table, statement, values.map(filterValue)) : null;
}

const READS_THE_TABLE = new Set(["scan", "sample", "count"]);
const ITEM_COMMANDS = new Set([...READS_THE_TABLE, "query", "get"]);
const SCHEMA_COMMANDS = new Set(["schema", "value_counts", "largest"]);

/**
 * Where a call goes on a table's page: scan(), sample(), count(), query() and get() -> the Items tab asking for the
 * same, schema(), value_counts() and largest() -> the Schema tab, sql() -> the PartiQL tab, table_info() -> the
 * Overview; null for a command, a call the page can't say or one about no table.
 */
export function tablePageForAction(action: Action): string | null {
  if (action.cli || !action.command) return null;
  if (action.command === "sql") return sqlRouteOf(action);
  const table = action.args?.[0] ?? action.kwargs?.table;
  if (typeof table !== "string") return null;
  if (action.command === "table_info") return tablePage(table);
  if (action.command === "schema") return schemaRouteOf(table, action);
  if (SCHEMA_COMMANDS.has(action.command)) return countingRouteOf(table, action);
  return ITEM_COMMANDS.has(action.command) ? itemsRouteOf(table, action) : null;
}

/** What a link to a finding's place on the page says. */
export function tableLabelFor(action: Action): string {
  if (action.command === "value_counts") return "Count its values";
  if (SCHEMA_COMMANDS.has(action.command ?? "")) return "Open Schema";
  return ITEM_COMMANDS.has(action.command ?? "") ? "See those items" : "Open it";
}

/**
 * The page an old report's address opens, from its command and form texts (`table=orders`, `attribute=status`): the
 * table's page on the tab that does it, or null when it names no table.
 */
export function tablePageForCommand(command: string, args: Record<string, string>): string | null {
  if (command === "sql") return sqlRouteOf({ call: command, command, kwargs: { statement: args.statement } });
  const { table, attribute = "", key = "", partition = "", n = "", index = "" } = args;
  if (!table) return null;
  if (command === "value_counts") return tablePage(table, SCHEMA_TAB, { attr: attribute });
  if (command === "schema") return tablePage(table, SCHEMA_TAB, { n });
  if (command === "largest") return tablePage(table, SCHEMA_TAB);
  if (!ITEM_COMMANDS.has(command)) return tablePage(table);
  return itemsRoute(table, { ...NO_QUERY, index, partition: partition || key, isSpread: command === "sample" });
}

/** The verdict's buttons: its items, then what they look like. */
export function tableVerdictLinks(page: TablePage) {
  const { name } = page.table;
  return [
    { label: "Write a query", href: tablePage(name, WRITER_TAB), isPrimary: false },
    { label: "Browse items", href: tablePage(name, ITEMS_TAB), isPrimary: true },
  ];
}

/** What a way to ask for items is called: 'The table' or the index's name. */
export function pathName(path: { index: string }): string {
  return path.index || "The table";
}

/** What one key lets you ask, in a sentence. */
export function pathWords(path: AccessPath): string {
  const { partition_key: partition, sort_key: sort } = path;
  if (sort) return `Give a ${partition} to get its items in ${sort} order, or only a range of ${sort}.`;
  if (path.index) return `Give a ${partition} to get every item that has it.`;
  return `Give a ${partition} to get its one item.`;
}

/** What a key was used for in the days read: '1,204 read and 80 write units in 24 h'; '' when that wasn't read. */
export function pathUseWords(path: AccessPath, window: DayWindow): string {
  const during = isUsual(window, DAY_LIMITS) ? "in 24 h" : inDays(window);
  if (path.read_units === null || path.write_units === null) return "";
  if (!path.read_units && !path.write_units) return `not used ${during}`;
  return `${unitsWords(path.read_units)} read and ${unitsWords(path.write_units)} write units ${during}`;
}

const HOURS_A_DAY = 24;
const MOST_HOURS_DRAWN = 72;

/** Units an hour as a chart draws them: a bar a day once there are more hours than it can show. */
export function drawnUnits(hourly: number[]): number[] {
  if (hourly.length <= MOST_HOURS_DRAWN) return hourly;
  const days: number[] = [];
  for (let end = hourly.length; end > 0; end -= HOURS_A_DAY) {
    const day = hourly.slice(Math.max(0, end - HOURS_A_DAY), end);
    days.unshift(day.reduce((sum, units) => sum + units, 0));
  }
  return days;
}

/** How much of the provisioned capacity the busiest period used, 0 to 1 and over; null on-demand or unread. */
export function capacityUsed(usage: TableUsage | null): number | null {
  if (!usage?.read_capacity || !usage.write_capacity) return null;
  return Math.max(usage.peak_reads / usage.read_capacity, usage.peak_writes / usage.write_capacity);
}

/** 0.42 -> '0.42', 4.224 -> '4.2', 22062.9 -> '22,063': read and write units. */
export function unitsWords(units: number): string {
  if (units >= 100) return Math.round(units).toLocaleString("en-US");
  if (units >= 1) return String(Math.round(units * 10) / 10);
  return String(Math.round(units * 100) / 100);
}

function spanWords(seconds: number): string {
  if (seconds < HOUR) return `${Math.max(1, Math.round(seconds / MINUTE))} min`;
  if (seconds < 2 * DAY) return `${Math.round(seconds / HOUR)} h`;
  return `${Math.round(seconds / DAY)} days`;
}

/** When an item with this time-to-live value (epoch seconds) goes: 'expires in 3 h', 'expired 2 days ago ...'. */
export function expiryWords(value: unknown, now = Date.now()): string {
  if (typeof value !== "number") return "not a number, so it never expires";
  const left = value - now / MS;
  if (left > 0) return `expires in ${spanWords(left)}`;
  return `expired ${spanWords(-left)} ago, DynamoDB deletes it within a few days`;
}

/** The table's own key attributes: its way to ask that names no index. */
export function tableKeysOf(paths: AccessPath[]): string[] {
  const own = paths.find((path) => !path.index);
  return own ? [own.partition_key, own.sort_key].filter(Boolean) : [];
}

const ACCOUNT_PART = 4;

/** Where the table is, which decides what a name in its items can open. */
export function homeOf({ table }: TablePage): Home {
  return { region: table.region, account: table.arn.split(":")[ACCOUNT_PART] ?? "" };
}

/** What a page of items read, in words: '50 items', '12 items match, of 5,000 read'. */
export function readWords(shown: number, scanned: number): string {
  const count = shown.toLocaleString("en-US");
  const noun = shown === 1 ? "item" : "items";
  if (scanned === shown) return `${count} ${noun}`;
  return `${count} ${noun} ${shown === 1 ? "matches" : "match"}, of ${scanned.toLocaleString("en-US")} read`;
}

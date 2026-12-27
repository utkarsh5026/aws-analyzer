/**
 * What DynamoDB's table list does with the tables it read, none of it asking AWS: the views that keep some of them (all,
 * throttled, no backups, unused) and how many each keeps, the search (every word in the name, the keys or the indexes),
 * the order a click on a column sorts by, the table the banner leads with, the words its cells say, and the address of
 * each step's read. The VPC list (vpcList.ts) is its model.
 */

import type { ListedTable, TableListing, TableListStep } from "../api/tableList";
import { type DayWindow, dayQuery } from "./dayWindow";
import { monthlyMoney, type StepState, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { DYNAMODB, drawnUnits, tablePage, tablePageForAction, unitsWords } from "./tablePage";

export { monthlyMoney, tookWords };

/** The list's address, #/dynamodb/tables, which #/dynamodb opens: it takes the place of the tables() report. */
export const TABLE_LIST_PAGE = "tables";
export const TABLE_STEPS: TableListStep[] = ["list", "numbers"];

const PERCENT = 100;
const TIGHT_SHARE = 0.8;

/** A view of the list: what it says, which tables it keeps, and whether it's offered only when it keeps one. */
export interface TableChip {
  key: string;
  label: string;
  tone: string;
  keeps: (table: ListedTable) => boolean;
  onlyWhenAny?: boolean;
}

/** Whether its status is a warning: anything but healthy, unused or not judged yet. */
export function isWorthALook(table: ListedTable): boolean {
  return table.tone === "bad" || table.tone === "warn";
}

export const TABLE_CHIPS: TableChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "throttled", label: "Throttled", tone: "bad", keeps: (table) => Boolean(table.throttled), onlyWhenAny: true },
  { key: "worth", label: "Worth a look", tone: "warn", keeps: isWorthALook, onlyWhenAny: true },
  { key: "backups", label: "No backups", tone: "", keeps: (table) => table.has_backups === false, onlyWhenAny: true },
  { key: "provisioned", label: "Provisioned", tone: "", keeps: (table) => table.capacity !== "", onlyWhenAny: true },
];

/** How many tables each view keeps, by its key. */
export function chipCounts(tables: ListedTable[]): Record<string, number> {
  return Object.fromEntries(TABLE_CHIPS.map((chip) => [chip.key, tables.filter(chip.keeps).length]));
}

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): TableChip[] {
  return TABLE_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** Whether every word of `text` is in the name, the keys, the indexes or the status. */
export function matchesSearch(table: ListedTable, text: string): boolean {
  const searched = [table.name, table.partition_key, table.sort_key, table.status, ...table.indexes].join(" ");
  return matchesTyped({ service: DYNAMODB, names: [table.name], text: searched }, text);
}

/** The columns a click sorts by. */
export type TableSortColumn = "name" | "problems" | "items" | "traffic" | "billing" | "cost";

/** The order the list is in: the column, and whether largest (worst) first. */
export interface TableSorting {
  column: TableSortColumn;
  descending: boolean;
}

export const FIRST_SORT: TableSorting = { column: "problems", descending: true };

/** The units it read and wrote, or null until they're read. */
export function unitsOf(table: ListedTable): number | null {
  if (table.read_units === null || table.write_units === null) return null;
  return table.read_units + table.write_units;
}

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<TableSortColumn, (table: ListedTable) => number | null>> = {
  items: (table) => table.items,
  traffic: unitsOf,
  billing: (table) => table.capacity_used,
  cost: (table) => table.monthly_cost,
};

function compareBy(column: TableSortColumn): (one: ListedTable, other: ListedTable) => number {
  if (column === "name") return (one, other) => one.name.localeCompare(other.name);
  const value = COLUMN_VALUES[column];
  if (!value) return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => (value(one) ?? 0) - (value(other) ?? 0);
}

/** The tables in the order asked, ties by name; one with nothing read for the column goes last either way. */
export function sortTables(tables: ListedTable[], sorting: TableSorting): ListedTable[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const isUnread = (table: ListedTable) => value !== undefined && value(table) === null;
  return [...tables].sort((one, other) => {
    const unread = Number(isUnread(one)) - Number(isUnread(other));
    if (unread) return unread;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: TableSorting, column: TableSortColumn): TableSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The tables the view and the search keep, in the order asked. */
export function shownTables(
  tables: ListedTable[],
  options: { chip: string; text: string; sorting: TableSorting },
): ListedTable[] {
  const chip = TABLE_CHIPS.find((each) => each.key === options.chip);
  const kept = tables.filter((table) => (chip?.keeps(table) ?? true) && matchesSearch(table, options.text));
  return sortTables(kept, options.sorting);
}

/** 'pk and sk · 2 indexes', 'id': what its items are asked for by. */
export function keyWords(table: ListedTable): string {
  if (!table.partition_key) return "";
  const keys = table.sort_key ? `${table.partition_key} and ${table.sort_key}` : table.partition_key;
  const { length } = table.indexes;
  return length ? `${keys} · ${length} index${length === 1 ? "" : "es"}` : keys;
}

/** What the traffic cell says: '1,204 read, 88 written', 'none' when nothing used it, 'not read' without CloudWatch. */
export function trafficWords(table: ListedTable): string {
  if (table.read_units === null || table.write_units === null) return "not read";
  if (!table.read_units && !table.write_units) return "none";
  return `${unitsWords(table.read_units)} read, ${unitsWords(table.write_units)} written`;
}

/** How it's billed, and for provisioned capacity how much of it the busiest period used. */
export function billingWords(table: ListedTable): { label: string; detail: string; isTight: boolean } {
  if (!table.capacity) return { label: table.on_demand ? "On demand" : "—", detail: "", isTight: false };
  const used = table.capacity_used;
  if (used === null) return { label: "Provisioned", detail: table.capacity, isTight: false };
  const share = used > 0 && used < 1 / PERCENT ? "under 1" : String(Math.round(used * PERCENT));
  return { label: "Provisioned", detail: `${share}% used at the busiest`, isTight: used >= TIGHT_SHARE };
}

/** Each hour's bar, 0 to 1 of the busiest hour; [] when nothing was read or written. */
export function hourHeights(trend: number[]): number[] {
  const drawn = drawnUnits(trend);
  const busiest = Math.max(0, ...drawn);
  return busiest ? drawn.map((units) => units / busiest) : [];
}

/** The table the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingTable(tables: ListedTable[]): ListedTable | undefined {
  return sortTables(tables, FIRST_SORT).find((table) => table.headline !== "");
}

/** Where the banner's button goes: the place its warning's call names on the table's page, else that page. */
export function bannerTarget(table: ListedTable): string {
  const warning = table.findings.find((finding) => finding.message.startsWith(table.headline));
  const targets = (warning?.actions ?? []).map(tablePageForAction);
  return targets.find((target) => target !== null) ?? tablePage(table.name);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: TableListing): TableListStep | null {
  return TABLE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/dynamodb/tables for a step. */
export function listAddress(step: TableListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${DYNAMODB}/tables?${query.toString()}`;
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface TableStepLine {
  step: TableListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<TableListStep, { label: string; title: string }> = {
  list: { label: "Tables and settings", title: "Reading every table's keys, indexes, billing and backups…" },
  numbers: {
    label: "Reads and writes",
    title: "Reading the reads, writes and throttles from CloudWatch…",
  },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: TableListStep[], reading: TableListStep | null, failed: boolean): TableStepLine[] {
  return TABLE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** The localStorage key the last list is kept under, and the most characters of one kept there. */
export const REMEMBERED_KEY = "aa-tl:default";
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): TableListing | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<TableListing> | null;
  const isListing =
    Array.isArray(listing?.tables) && Array.isArray(listing?.steps) && typeof listing?.read_at === "string";
  return isListing ? (listing as TableListing) : null;
}

/** What the list says when a view or search keeps nothing. */
export function emptyWords(listing: TableListing, text: string, chip: string): string {
  if (!listing.tables.length)
    return `No DynamoDB tables in ${listing.region || "this region"}. If yours are in another region, start the server with --region.`;
  if (text) return `No table matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  return "No table in this view.";
}

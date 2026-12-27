/**
 * What the RDS list does with the databases it read, none of it asking AWS: the views that keep some of them and how many
 * each keeps, the search, the order a click on a column sorts by, the databases about to run out of something, and what each costs. The Redshift
 * list (redshiftList.ts) is its model.
 */

import type { DatabaseListing, DatabaseListStep, Limit, ListedDatabase } from "../api/rds";
import { type DayWindow, dayQuery } from "./dayWindow";
import { monthlyMoney, type StepState, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { RDS } from "./rds";

export { monthlyMoney, tookWords };

export const DATABASE_STEPS: DatabaseListStep[] = ["list", "usage"];

export interface DatabaseChip {
  key: string;
  label: string;
  tone: string;
  keeps: (database: ListedDatabase) => boolean;
}

/** Whether its status is a warning. */
export function isWorthALook(database: ListedDatabase): boolean {
  return database.tone === "bad" || database.tone === "warn";
}

/** Whether something is nearly used up. */
export function isNearALimit(database: ListedDatabase): boolean {
  return database.limits.some((limit) => limit.tone !== "ok");
}

export function isAurora(database: ListedDatabase): boolean {
  return database.engine.startsWith("Aurora");
}

export const DATABASE_CHIPS: DatabaseChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "worth", label: "Worth a look", tone: "bad", keeps: isWorthALook },
  { key: "limit", label: "Near a limit", tone: "bad", keeps: isNearALimit },
  { key: "unused", label: "Not used", tone: "bad", keeps: (database) => database.status === "Not used" },
  { key: "aurora", label: "Aurora", tone: "", keeps: isAurora },
  { key: "rds", label: "RDS", tone: "", keeps: (database) => !isAurora(database) },
];

/** How many databases each view keeps, by its key. */
export function chipCounts(databases: ListedDatabase[]): Record<string, number> {
  return Object.fromEntries(DATABASE_CHIPS.map((chip) => [chip.key, databases.filter(chip.keeps).length]));
}

/** The views worth offering: all, the one picked, and every other that keeps something. */
export function offeredChips(counts: Record<string, number>, picked: string): DatabaseChip[] {
  return DATABASE_CHIPS.filter((chip) => chip.key === "all" || chip.key === picked || (counts[chip.key] ?? 0) > 0);
}

/** Whether every word of `text` is in the name, engine, size, status or its instances' names, or it's the address of one of them. */
export function matchesSearch(database: ListedDatabase, text: string): boolean {
  const { ref, size, engine, version, status, why, name, members } = database;
  const searched = [ref, engine, version, size, status, why, ...members].join(" ");
  return matchesTyped({ service: RDS, names: [name, ref, ...members], text: searched }, text);
}

/** The list's columns of limits. Serverless capacity shares CPU's: it's how much computing it may use. */
export type LimitColumn = "storage" | "connections" | "memory" | "cpu" | "speed";

/** What a database could run out of under a column, the closest when two share it; null when it has none. */
export function limitIn(database: ListedDatabase, column: LimitColumn): Limit | null {
  const keys = column === "cpu" ? ["cpu", "capacity"] : [column];
  const found = database.limits.filter((limit) => keys.includes(limit.key));
  return found.sort((one, other) => other.share - one.share)[0] ?? null;
}

export type DatabaseSortColumn = "name" | "problems" | LimitColumn | "cost";

export interface DatabaseSorting {
  column: DatabaseSortColumn;
  descending: boolean;
}

export const FIRST_SORT: DatabaseSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<DatabaseSortColumn, (database: ListedDatabase) => number | null>> = {
  storage: (database) => limitIn(database, "storage")?.share ?? null,
  connections: (database) => limitIn(database, "connections")?.share ?? null,
  memory: (database) => limitIn(database, "memory")?.share ?? null,
  cpu: (database) => limitIn(database, "cpu")?.share ?? null,
  speed: (database) => limitIn(database, "speed")?.share ?? null,
  cost: (database) => database.monthly_cost,
};

/** The databases in the order asked, ties by name; one with nothing known for the column goes last either way. */
export function sortDatabases(databases: ListedDatabase[], sorting: DatabaseSorting): ListedDatabase[] {
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const byName = (one: ListedDatabase, other: ListedDatabase) => one.name.localeCompare(other.name);
  return [...databases].sort((one, other) => {
    if (sorting.column === "name") return direction * byName(one, other);
    if (!value) return direction * compareRanks(one.rank, other.rank) || byName(one, other);
    const [first, second] = [value(one), value(other)];
    if (first === null || second === null)
      return Number(first === null) - Number(second === null) || byName(one, other);
    return direction * (first - second) || byName(one, other);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: DatabaseSorting, column: DatabaseSortColumn): DatabaseSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The databases the view and the search keep, in the order asked. */
export function shownDatabases(
  databases: ListedDatabase[],
  options: { chip: string; text: string; sorting: DatabaseSorting },
): ListedDatabase[] {
  const chip = DATABASE_CHIPS.find((each) => each.key === options.chip);
  const kept = databases.filter((each) => (chip?.keeps(each) ?? true) && matchesSearch(each, options.text));
  return sortDatabases(kept, options.sorting);
}

const MOST_SHORT = 3;

/** The databases about to run out of something, the most urgent first: what the list opens with. */
export function runningOut(databases: ListedDatabase[]): { database: ListedDatabase; limit: Limit }[] {
  return sortDatabases(databases, FIRST_SORT)
    .flatMap((database) => {
      const { closest } = database;
      return closest && closest.tone !== "ok" ? [{ database, limit: closest }] : [];
    })
    .slice(0, MOST_SHORT);
}

const LEFT_WORDS: Record<Limit["key"], string> = {
  storage: "of its disk used",
  connections: "of its connections used",
  memory: "of its memory used",
  capacity: "of its capacity used",
  cpu: "of its CPU used",
  speed: "of its disk speed used",
};

/** A limit as one big figure and what it counts: '6 days' 'until its disk is full', '93%' 'of its connections used'. */
export function urgency(limit: Limit): { figure: string; words: string } {
  if (limit.key === "storage" && limit.days !== null) {
    const days = Math.round(limit.days);
    const figure = days < 1 ? "Under a day" : `${days} day${days === 1 ? "" : "s"}`;
    return { figure, words: "until its disk is full" };
  }
  return { figure: `${Math.round(limit.share * 100)}%`, words: LEFT_WORDS[limit.key] };
}

export interface CostSlice {
  name: string;
  monthly: number;
  isUnused: boolean;
}

/** What each database costs, the largest first, those with no price left out. */
export function costSlices(databases: ListedDatabase[]): CostSlice[] {
  return databases
    .map(({ name, monthly_cost: monthly, status }) => ({
      name,
      monthly: monthly ?? 0,
      isUnused: status === "Not used",
    }))
    .filter((slice) => slice.monthly > 0)
    .sort((one, other) => other.monthly - one.monthly);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: DatabaseListing): DatabaseListStep | null {
  return DATABASE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/rds/databases for a step. */
export function listAddress(step: DatabaseListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${RDS}/databases?${query.toString()}`;
}

export interface DatabaseStepLine {
  step: DatabaseListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<DatabaseListStep, { label: string; title: string }> = {
  list: { label: "Instances and clusters", title: "Reading every database and how it's set up…" },
  usage: { label: "Their numbers", title: "Reading how busy and how full each is from CloudWatch…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(
  done: DatabaseListStep[],
  reading: DatabaseListStep | null,
  failed: boolean,
): DatabaseStepLine[] {
  return DATABASE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** What the list says when there's nothing to show. */
export function emptyWords(listing: DatabaseListing, text: string): string {
  if (!listing.databases.length) return `No RDS or Aurora databases in ${listing.region || "this region"}.`;
  return text ? `No database matches '${text}'.` : "No database in this view.";
}

/** What a database is, in a line: 'Aurora PostgreSQL 16.4 · 2 × db.r7g.large · copy of orders-db'. */
export function setupWords(database: ListedDatabase): string {
  const engine = `${database.engine} ${database.version.split(".mysql_aurora")[0]}`;
  return [engine, database.size, database.copy_of && `copy of ${database.copy_of}`].filter(Boolean).join(" · ");
}

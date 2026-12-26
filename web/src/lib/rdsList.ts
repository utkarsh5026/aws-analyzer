/**
 * What the RDS list does with the databases it read, none of it asking AWS: the views that keep some of them and how many
 * each keeps, the search, the order a click on a column sorts by, and the database the banner leads with. The Redshift
 * list (redshiftList.ts) is its model.
 */

import type { DatabaseListing, DatabaseListStep, ListedDatabase } from "../api/rds";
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

export type DatabaseSortColumn = "name" | "problems" | "closest" | "cost";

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
  closest: (database) => database.closest?.share ?? null,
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

/** The database the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingDatabase(databases: ListedDatabase[]): ListedDatabase | undefined {
  return sortDatabases(databases, FIRST_SORT).find((database) =>
    database.findings.some((finding) => finding.level === "warn"),
  );
}

/** What the databases cost a month together, those with no price left out. */
export function totalCost(databases: ListedDatabase[]): number {
  return databases.reduce((sum, database) => sum + (database.monthly_cost ?? 0), 0);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: DatabaseListing): DatabaseListStep | null {
  return DATABASE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/rds/databases for a step. */
export function listAddress(step: DatabaseListStep, refresh = false): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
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
  usage: { label: "A week of their numbers", title: "Reading how busy and how full each is from CloudWatch…" },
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

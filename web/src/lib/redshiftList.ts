/**
 * What the Redshift list does with the warehouses it read, none of it asking AWS: the views that keep some of them and
 * how many each keeps, the search, the order a click on a column sorts by, and the warehouse the banner leads with. The
 * ECS list (ecsList.ts) is its model.
 */

import type { ListedWarehouse, WarehouseListing, WarehouseListStep } from "../api/redshift";
import { type DayWindow, dayQuery } from "./dayWindow";
import { monthlyMoney, type StepState, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { kindWords, REDSHIFT } from "./redshift";

export { monthlyMoney, tookWords };

export const WAREHOUSE_STEPS: WarehouseListStep[] = ["list", "usage"];
const IDLE_WORTH_A_LOOK = 0.4;
const DISK_HIGH = 80;
const WAITING_HIGH = 0.2;

export interface WarehouseChip {
  key: string;
  label: string;
  tone: string;
  keeps: (warehouse: ListedWarehouse) => boolean;
}

/** Whether its status is a warning. */
export function isWorthALook(warehouse: ListedWarehouse): boolean {
  return warehouse.tone === "bad" || warehouse.tone === "warn";
}

/** Whether nodes are billed for many hours with nobody connected; a workgroup isn't billed for those. */
export function isOftenIdle(warehouse: ListedWarehouse): boolean {
  return warehouse.kind === "cluster" && (warehouse.idle ?? 0) >= IDLE_WORTH_A_LOOK;
}

export const WAREHOUSE_CHIPS: WarehouseChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "worth", label: "Worth a look", tone: "bad", keeps: isWorthALook },
  { key: "idle", label: "Billed while idle", tone: "bad", keeps: isOftenIdle },
  { key: "cluster", label: "Clusters", tone: "", keeps: (warehouse) => warehouse.kind === "cluster" },
  { key: "serverless", label: "Serverless", tone: "", keeps: (warehouse) => warehouse.kind === "serverless" },
];

/** How many warehouses each view keeps, by its key. */
export function chipCounts(warehouses: ListedWarehouse[]): Record<string, number> {
  return Object.fromEntries(WAREHOUSE_CHIPS.map((chip) => [chip.key, warehouses.filter(chip.keeps).length]));
}

/** The views worth offering: all, the one picked, and every other that keeps something. */
export function offeredChips(counts: Record<string, number>, picked: string): WarehouseChip[] {
  return WAREHOUSE_CHIPS.filter((chip) => chip.key === "all" || chip.key === picked || (counts[chip.key] ?? 0) > 0);
}

/** Whether every word of `text` is in the name, kind, size, database or status, or it's the address of this one. */
export function matchesSearch(warehouse: ListedWarehouse, text: string): boolean {
  const { ref, size, database, status, why, name, id } = warehouse;
  const searched = [ref, kindWords(ref), size, database, status, why].join(" ");
  return matchesTyped({ service: REDSHIFT, names: [name, ref, id], text: searched }, text);
}

export type WarehouseSortColumn = "name" | "problems" | "used" | "waiting" | "stored" | "cost";

export interface WarehouseSorting {
  column: WarehouseSortColumn;
  descending: boolean;
}

export const FIRST_SORT: WarehouseSorting = { column: "problems", descending: true };

/** The share of hours someone was connected, 0 to 1. */
export function usedShare(warehouse: ListedWarehouse): number | null {
  return warehouse.idle === null ? null : 1 - warehouse.idle;
}

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<WarehouseSortColumn, (warehouse: ListedWarehouse) => number | null>> = {
  used: usedShare,
  waiting: (warehouse) => warehouse.waiting,
  stored: (warehouse) => warehouse.stored_gb,
  cost: (warehouse) => warehouse.monthly_cost,
};

/** The warehouses in the order asked, ties by name; one with nothing known for the column goes last either way. */
export function sortWarehouses(warehouses: ListedWarehouse[], sorting: WarehouseSorting): ListedWarehouse[] {
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const byName = (one: ListedWarehouse, other: ListedWarehouse) => one.name.localeCompare(other.name);
  return [...warehouses].sort((one, other) => {
    if (sorting.column === "name") return direction * byName(one, other);
    if (!value) return direction * compareRanks(one.rank, other.rank) || byName(one, other);
    const [first, second] = [value(one), value(other)];
    if (first === null || second === null)
      return Number(first === null) - Number(second === null) || byName(one, other);
    return direction * (first - second) || byName(one, other);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: WarehouseSorting, column: WarehouseSortColumn): WarehouseSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The warehouses the view and the search keep, in the order asked. */
export function shownWarehouses(
  warehouses: ListedWarehouse[],
  options: { chip: string; text: string; sorting: WarehouseSorting },
): ListedWarehouse[] {
  const chip = WAREHOUSE_CHIPS.find((each) => each.key === options.chip);
  const kept = warehouses.filter((each) => (chip?.keeps(each) ?? true) && matchesSearch(each, options.text));
  return sortWarehouses(kept, options.sorting);
}

/** The tone of a disk that full (percent), and of queries that wait that much of their time (0 to 1). */
export function diskTone(percent: number | null): string {
  return percent !== null && percent >= DISK_HIGH ? "bad" : "";
}

export function waitingTone(share: number | null): string {
  return share !== null && share >= WAITING_HIGH ? "bad" : "";
}

/** The warehouse the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingWarehouse(warehouses: ListedWarehouse[]): ListedWarehouse | undefined {
  return sortWarehouses(warehouses, FIRST_SORT).find((warehouse) =>
    warehouse.findings.some((finding) => finding.level === "warn"),
  );
}

/** What the warehouses cost a month together, those with no price left out. */
export function totalCost(warehouses: ListedWarehouse[]): number {
  return warehouses.reduce((sum, warehouse) => sum + (warehouse.monthly_cost ?? 0), 0);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: WarehouseListing): WarehouseListStep | null {
  return WAREHOUSE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/redshift/warehouses for a step. */
export function listAddress(step: WarehouseListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${REDSHIFT}/warehouses?${query.toString()}`;
}

export interface WarehouseStepLine {
  step: WarehouseListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<WarehouseListStep, { label: string; title: string }> = {
  list: { label: "Clusters and workgroups", title: "Reading every cluster and Serverless workgroup…" },
  usage: { label: "Their numbers", title: "Reading how busy and how full they are from CloudWatch…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(
  done: WarehouseListStep[],
  reading: WarehouseListStep | null,
  failed: boolean,
): WarehouseStepLine[] {
  return WAREHOUSE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** What the list says when there's nothing to show. */
export function emptyWords(listing: WarehouseListing, text: string): string {
  if (!listing.warehouses.length) return `No Redshift warehouses in ${listing.region || "this region"}.`;
  return text ? `No warehouse matches '${text}'.` : "No warehouse in this view.";
}

/**
 * What the ECS service list does with the services it read, none of it asking AWS: the views that keep some of them and
 * how many each keeps, the search, the order a click on a column sorts by, each service's tasks as squares, and the
 * service the banner leads with. The VPC list (vpcList.ts) is its model.
 */

import type { EcsListing, EcsListStep, ListedService } from "../api/ecs";
import { type DayWindow, dayQuery } from "./dayWindow";
import { ECS } from "./ecs";
import { monthlyMoney, type StepState, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";

export { monthlyMoney, tookWords };

export const ECS_STEPS: EcsListStep[] = ["list", "usage"];

/** The most squares a line draws: the rest are said as a number. */
export const MOST_SQUARES = 16;

export interface EcsChip {
  key: string;
  label: string;
  tone: string;
  keeps: (service: ListedService) => boolean;
}

/** Whether fewer tasks run than it should have. */
export function isShort(service: ListedService): boolean {
  return service.running < service.desired;
}

/** Whether its status is a warning: anything but healthy or scaled to zero. */
export function isWorthALook(service: ListedService): boolean {
  return service.tone === "bad" || service.tone === "warn";
}

export const ECS_CHIPS: EcsChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "worth", label: "Worth a look", tone: "bad", keeps: isWorthALook },
  { key: "short", label: "Short of tasks", tone: "bad", keeps: isShort },
  { key: "failing", label: "Tasks failed", tone: "bad", keeps: (service) => service.failed > 0 },
  { key: "zero", label: "Scaled to zero", tone: "", keeps: (service) => service.desired === 0 },
];

/** How many services each view keeps, by its key. */
export function chipCounts(services: ListedService[]): Record<string, number> {
  return Object.fromEntries(ECS_CHIPS.map((chip) => [chip.key, services.filter(chip.keeps).length]));
}

/** The views worth offering: all, the one picked, and every other that keeps something. */
export function offeredChips(counts: Record<string, number>, picked: string): EcsChip[] {
  return ECS_CHIPS.filter((chip) => chip.key === "all" || chip.key === picked || (counts[chip.key] ?? 0) > 0);
}

/** Whether every word of `text` is in the name, cluster, status, image version or what it runs on. */
export function matchesSearch(service: ListedService, text: string): boolean {
  const searched = [service.ref, service.status, service.why, service.definition, service.launch].join(" ");
  return matchesTyped({ service: ECS, names: [service.name, service.ref], text: searched }, text);
}

export type EcsSortColumn = "name" | "problems" | "tasks" | "cpu" | "memory" | "cost";

export interface EcsSorting {
  column: EcsSortColumn;
  descending: boolean;
}

export const FIRST_SORT: EcsSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<EcsSortColumn, (service: ListedService) => number | null>> = {
  tasks: (service) => service.desired,
  cpu: (service) => service.cpu_peak,
  memory: (service) => service.memory_peak,
  cost: (service) => service.monthly_cost,
};

/** The services in the order asked, ties by name; one with nothing known for the column goes last either way. */
export function sortServices(services: ListedService[], sorting: EcsSorting): ListedService[] {
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const byName = (one: ListedService, other: ListedService) => one.ref.localeCompare(other.ref);
  return [...services].sort((one, other) => {
    if (sorting.column === "name") return direction * byName(one, other);
    if (!value) return direction * compareRanks(one.rank, other.rank) || byName(one, other);
    const [first, second] = [value(one), value(other)];
    if (first === null || second === null)
      return Number(first === null) - Number(second === null) || byName(one, other);
    return direction * (first - second) || byName(one, other);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: EcsSorting, column: EcsSortColumn): EcsSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The services the view and the search keep, in the order asked. */
export function shownServices(
  services: ListedService[],
  options: { chip: string; text: string; sorting: EcsSorting },
): ListedService[] {
  const chip = ECS_CHIPS.find((each) => each.key === options.chip);
  const kept = services.filter((service) => (chip?.keeps(service) ?? true) && matchesSearch(service, options.text));
  return sortServices(kept, options.sorting);
}

/** A service's tasks as squares: 'up', 'starting' or 'missing', at most MOST_SQUARES, and how many more it has. */
export function taskSquares(service: ListedService): { squares: string[]; more: number } {
  const starting = Math.min(service.pending, Math.max(service.desired - service.running, 0));
  const missing = Math.max(service.desired - service.running - starting, 0);
  const all = Math.max(service.desired, service.running);
  const squares = [
    ...Array<string>(Math.min(missing, MOST_SQUARES)).fill("missing"),
    ...Array<string>(Math.min(starting, MOST_SQUARES)).fill("starting"),
    ...Array<string>(Math.min(service.running, MOST_SQUARES)).fill("up"),
  ].slice(0, MOST_SQUARES);
  return { squares: squares.reverse(), more: Math.max(all - MOST_SQUARES, 0) };
}

/** What's under the squares: '2 of 4 running'. */
export function taskWords(service: ListedService): string {
  if (!service.desired && !service.running) return "none wanted";
  return `${service.running} of ${service.desired} running`;
}

/** The tone of a share of CPU or memory at its highest: 'bad' at 90% of the memory, 'warn' at 85% of the CPU. */
export function shareTone(percent: number | null, isMemory: boolean): string {
  if (percent === null) return "";
  if (isMemory) return percent >= 90 ? "bad" : "";
  return percent >= 95 ? "warn" : "";
}

/** The service the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingService(services: ListedService[]): ListedService | undefined {
  return sortServices(services, FIRST_SORT).find((service) =>
    service.findings.some((finding) => finding.level === "warn"),
  );
}

/** What the services cost a month together, those with no price left out. */
export function totalCost(services: ListedService[]): number {
  return services.reduce((sum, service) => sum + (service.monthly_cost ?? 0), 0);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: EcsListing): EcsListStep | null {
  return ECS_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/ecs/services for a step. */
export function listAddress(step: EcsListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${ECS}/services?${query.toString()}`;
}

export interface EcsStepLine {
  step: EcsListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<EcsListStep, { label: string; title: string }> = {
  list: {
    label: "Services and their tasks",
    title: "Reading every cluster's services and the tasks that stopped lately…",
  },
  usage: { label: "CPU and memory", title: "Reading how much of their CPU and memory they use from CloudWatch…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: EcsListStep[], reading: EcsListStep | null, failed: boolean): EcsStepLine[] {
  return ECS_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** What the list says when there's nothing to show. */
export function emptyWords(listing: EcsListing, text: string): string {
  if (!listing.services.length) return `No ECS services in ${listing.region || "this region"}.`;
  return text ? `No service matches '${text}'.` : "No service in this view.";
}

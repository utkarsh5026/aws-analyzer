/**
 * What the VPC list does with the VPCs it read, none of it asking AWS: the views that keep some of them (all, can't get
 * out, open to the internet, worth fixing, empty) and how many each keeps, the search (every word in the name, ID,
 * range, subnets or what runs inside), the order a click on a column sorts by, each VPC's subnets as squares by zone,
 * the VPC the banner leads with, and the address of each step's read. API Gateway's API list (apiList.ts) is its model.
 */

import type { ListedSubnet, ListedVpc, VpcListing, VpcListStep } from "../api/vpcList";
import { type DayWindow, dayQuery } from "./dayWindow";
import { monthlyMoney, type StepState, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { gbWords, VPC, vpcPage, vpcPageForAction } from "./vpcPage";

export { gbWords, monthlyMoney, tookWords };

export const VPC_STEPS: VpcListStep[] = ["list", "traffic"];

/** The most squares a line draws: the rest are said as a number. */
export const MOST_SQUARES = 24;

/** A view of the list: what it says, which VPCs it keeps, and whether it's offered only when it keeps one. */
export interface VpcChip {
  key: string;
  label: string;
  tone: string;
  keeps: (vpc: ListedVpc) => boolean;
  onlyWhenAny?: boolean;
}

/** Whether something in it runs in a subnet with no way out. */
export function isStranded(vpc: ListedVpc): boolean {
  return vpc.subnets.some((subnet) => subnet.state === "broken" && subnet.things > 0);
}

/** Whether nothing runs in it. */
export function isEmpty(vpc: ListedVpc): boolean {
  return vpc.things.length === 0;
}

/** Whether its status is a warning: anything but healthy or empty. */
export function isWorthALook(vpc: ListedVpc): boolean {
  return vpc.tone === "bad" || vpc.tone === "warn";
}

export const VPC_CHIPS: VpcChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "stranded", label: "Can't get out", tone: "bad", keeps: isStranded, onlyWhenAny: true },
  { key: "worth", label: "Worth a look", tone: "warn", keeps: isWorthALook, onlyWhenAny: true },
  { key: "nat", label: "Has a NAT gateway", tone: "", keeps: (vpc) => vpc.nat_gateways > 0, onlyWhenAny: true },
  { key: "empty", label: "Empty", tone: "idle", keeps: isEmpty, onlyWhenAny: true },
];

/** How many VPCs each view keeps, by its key. */
export function chipCounts(vpcs: ListedVpc[]): Record<string, number> {
  return Object.fromEntries(VPC_CHIPS.map((chip) => [chip.key, vpcs.filter(chip.keeps).length]));
}

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): VpcChip[] {
  return VPC_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** Whether every word of `text` is in the name, ID, range, status, subnets or what runs inside. */
export function matchesSearch(vpc: ListedVpc, text: string): boolean {
  const searched = [
    vpc.name,
    vpc.id,
    vpc.cidr,
    vpc.status,
    vpc.is_default ? "default" : "",
    ...vpc.things.map((thing) => thing.words),
    ...vpc.subnets.map((subnet) => `${subnet.label} ${subnet.zone}`),
  ].join(" ");
  return matchesTyped({ service: VPC, names: [vpc.name, vpc.id], text: searched }, text);
}

/** The columns a click sorts by. */
export type VpcSortColumn = "name" | "problems" | "inside" | "subnets" | "traffic" | "cost";

/** The order the list is in: the column, and whether largest (worst) first. */
export interface VpcSorting {
  column: VpcSortColumn;
  descending: boolean;
}

export const FIRST_SORT: VpcSorting = { column: "problems", descending: true };

/** How many things run in it. */
export function thingsIn(vpc: ListedVpc): number {
  return vpc.things.reduce((sum, thing) => sum + thing.count, 0);
}

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<VpcSortColumn, (vpc: ListedVpc) => number | null>> = {
  inside: thingsIn,
  subnets: (vpc) => vpc.subnets.length,
  traffic: (vpc) => vpc.nat_gb,
  cost: (vpc) => vpc.monthly_cost,
};

function compareBy(column: VpcSortColumn): (one: ListedVpc, other: ListedVpc) => number {
  if (column === "name") return (one, other) => one.label.localeCompare(other.label);
  const value = COLUMN_VALUES[column];
  if (!value) return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => (value(one) ?? 0) - (value(other) ?? 0);
}

/** The VPCs in the order asked, ties by name; one with nothing read for the column goes last either way. */
export function sortVpcs(vpcs: ListedVpc[], sorting: VpcSorting): ListedVpc[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const isUnread = (vpc: ListedVpc) => value !== undefined && value(vpc) === null;
  return [...vpcs].sort((one, other) => {
    const unread = Number(isUnread(one)) - Number(isUnread(other));
    if (unread) return unread;
    return direction * compare(one, other) || one.label.localeCompare(other.label);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: VpcSorting, column: VpcSortColumn): VpcSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The VPCs the view and the search keep, in the order asked. */
export function shownVpcs(
  vpcs: ListedVpc[],
  options: { chip: string; text: string; sorting: VpcSorting },
): ListedVpc[] {
  const chip = VPC_CHIPS.find((each) => each.key === options.chip);
  const kept = vpcs.filter((vpc) => (chip?.keeps(vpc) ?? true) && matchesSearch(vpc, options.text));
  return sortVpcs(kept, options.sorting);
}

/** A subnet's square: its tone, and filled when something runs in it. */
export interface Square {
  key: string;
  tone: string;
  isLivedIn: boolean;
}

/** One zone's squares, side by side. */
export interface SquareZone {
  zone: string;
  squares: Square[];
}

function squareTone(subnet: ListedSubnet): string {
  if (subnet.state === "broken") return "bad";
  return subnet.state === "out" ? "ok" : "";
}

/** A VPC's first MOST_SQUARES subnets as squares by zone, and how many more it has. */
export function subnetSquares(vpc: ListedVpc): { zones: SquareZone[]; more: number } {
  const zones = new Map<string, Square[]>();
  vpc.subnets.slice(0, MOST_SQUARES).forEach((subnet, place) => {
    const square = { key: `${place}-${subnet.label}`, tone: squareTone(subnet), isLivedIn: subnet.things > 0 };
    zones.set(subnet.zone, [...(zones.get(subnet.zone) ?? []), square]);
  });
  return {
    zones: [...zones].map(([zone, squares]) => ({ zone, squares })),
    more: Math.max(0, vpc.subnets.length - MOST_SQUARES),
  };
}

/** What's under the squares: '2 of 3 private get out', else '6 in 3 zones'. */
export function subnetWords(vpc: ListedVpc): string {
  if (!vpc.subnets.length) return "no subnets";
  if (vpc.private_subnets) return `${vpc.getting_out} of ${vpc.private_subnets} private get out`;
  return `${vpc.subnets.length} in ${vpc.zones} zone${vpc.zones === 1 ? "" : "s"}`;
}

/** What the traffic cell says of a VPC with no NAT gateway: how it reaches the internet, if it does. */
export function noNatWords(vpc: ListedVpc): string {
  return vpc.has_internet_gateway ? "internet gateway only" : "no gateway";
}

/** Each day's bar in the traffic column, 0 to 1 of the busiest day; [] when nothing went through. */
export function dayHeights(trend: number[]): number[] {
  const busiest = Math.max(0, ...trend);
  return busiest ? trend.map((gb) => gb / busiest) : [];
}

/** The VPC the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingVpc(vpcs: ListedVpc[]): ListedVpc | undefined {
  return sortVpcs(vpcs, FIRST_SORT).find((vpc) => vpc.findings.some((finding) => finding.level === "warn"));
}

/** Where the banner's button goes: the tab its first warning's call names, else the VPC's page. */
export function bannerTarget(vpc: ListedVpc): string {
  const warning = vpc.findings.find((finding) => finding.level === "warn");
  for (const action of warning?.actions ?? []) {
    const target = vpcPageForAction([vpc.ref, vpc.name, vpc.id], action);
    if (target) return target;
  }
  return vpcPage(vpc.ref);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: VpcListing): VpcListStep | null {
  return VPC_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/vpc/vpcs for a step. */
export function listAddress(step: VpcListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${VPC}/vpcs?${query.toString()}`;
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface VpcStepLine {
  step: VpcListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<VpcListStep, { label: string; title: string }> = {
  list: { label: "VPCs and what's in them", title: "Reading every VPC's subnets, routes, gateways and interfaces…" },
  traffic: { label: "NAT traffic", title: "Reading what the NAT gateways carried from CloudWatch…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: VpcListStep[], reading: VpcListStep | null, failed: boolean): VpcStepLine[] {
  return VPC_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** The localStorage key the last list is kept under, and the most characters of one kept there. */
export const REMEMBERED_KEY = "aa-vl:default";
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): VpcListing | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<VpcListing> | null;
  const isListing =
    Array.isArray(listing?.vpcs) && Array.isArray(listing?.steps) && typeof listing?.read_at === "string";
  return isListing ? (listing as VpcListing) : null;
}

/** What the list says when a view or search keeps nothing. */
export function emptyWords(listing: VpcListing, text: string, chip: string): string {
  if (!listing.vpcs.length) return `No VPCs in ${listing.region || "this region"}.`;
  if (text) return `No VPC matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  return "No VPC in this view.";
}

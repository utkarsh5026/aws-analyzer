/**
 * What the IAM role list does with the roles it read, none of it asking AWS: the views that keep some of them and how
 * many each keeps, the search, the order a click on a column sorts by, the map of who can get in against how much they can do. The ECS
 * service list (ecsList.ts) is its model.
 */

import type { Exposure, ListedRole, Power, RoleListing, RoleListStep } from "../api/iam";
import { type StepState, tookWords } from "./functionList";
import { IAM } from "./iam";
import { matchesTyped } from "./pasted";

export { tookWords };

export const ROLE_STEPS: RoleListStep[] = ["list", "policies"];

export interface RoleChip {
  key: string;
  label: string;
  tone: string;
  keeps: (role: ListedRole) => boolean;
}

/** Whether something about it is wrong, not just worth knowing. */
export function isWorthALook(role: ListedRole): boolean {
  return role.tone === "bad" || role.tone === "warn";
}

/** Whether an AWS service made it and looks after it: nothing here to change. */
export function isAwsOwn(role: ListedRole): boolean {
  return role.owner === "aws";
}

export const ROLE_CHIPS: RoleChip[] = [
  { key: "yours", label: "Yours", tone: "", keeps: (role) => !isAwsOwn(role) },
  { key: "worth", label: "Worth a look", tone: "bad", keeps: isWorthALook },
  { key: "admin", label: "Administrators", tone: "", keeps: (role) => role.is_admin },
  { key: "shared", label: "Other accounts", tone: "", keeps: (role) => role.is_shared },
  { key: "unused", label: "Unused", tone: "", keeps: (role) => role.is_unused },
  { key: "aws", label: "AWS's own", tone: "", keeps: isAwsOwn },
];

/** The view the list opens on: AWS's own roles have nothing to fix, so they wait in theirs. */
export const FIRST_CHIP = "yours";

/** How many roles each view keeps, by its key. */
export function chipCounts(roles: ListedRole[]): Record<string, number> {
  return Object.fromEntries(ROLE_CHIPS.map((chip) => [chip.key, roles.filter(chip.keeps).length]));
}

/** The views worth offering: the first, the one picked, and every other that keeps something. */
export function offeredChips(counts: Record<string, number>, picked: string): RoleChip[] {
  return ROLE_CHIPS.filter((chip) => chip.key === FIRST_CHIP || chip.key === picked || (counts[chip.key] ?? 0) > 0);
}

/** Who can use a role, in a line: 'Lambda and account 2109', 'nobody'. */
export function usersWords(role: ListedRole): string {
  const users = [...new Set(role.trusted.map((each) => each.words))];
  if (!users.length) return "nobody";
  return users.length > 2 ? `${users[0]} and ${users.length - 1} more` : users.join(" and ");
}

/** Whether every word of `text` is in its name, who uses it, what it can do, its status or its policies. */
export function matchesSearch(role: ListedRole, text: string): boolean {
  const users = role.trusted.flatMap((each) => [each.words, each.name]);
  const searched = [role.name, role.path, role.status, role.why, role.can, ...users, ...role.policies].join(" ");
  return matchesTyped({ service: IAM, names: [role.name], text: searched }, text);
}

export type RoleSortColumn = "name" | "problems" | "users" | "can" | "used";

export interface RoleSorting {
  column: RoleSortColumn;
  descending: boolean;
}

export const FIRST_SORT: RoleSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const TEXT_COLUMNS: Partial<Record<RoleSortColumn, (role: ListedRole) => string>> = {
  name: (role) => role.name,
  users: usersWords,
  can: (role) => role.can,
};

function usedAt(role: ListedRole): number {
  return role.last_used ? Date.parse(role.last_used) : 0;
}

/** The roles in the order asked, ties by name; one never used counts as the longest ago. */
export function sortRoles(roles: ListedRole[], sorting: RoleSorting): ListedRole[] {
  const direction = sorting.descending ? -1 : 1;
  const text = TEXT_COLUMNS[sorting.column];
  const compared = (one: ListedRole, other: ListedRole) => {
    if (text) return text(one).localeCompare(text(other));
    return sorting.column === "used" ? usedAt(one) - usedAt(other) : compareRanks(one.rank, other.rank);
  };
  return [...roles].sort((one, other) => direction * compared(one, other) || one.name.localeCompare(other.name));
}

/** The order after a click on `column`: the other way when it's the one sorted by, else A to Z, or the newest or worst first. */
export function nextSorting(sorting: RoleSorting, column: RoleSortColumn): RoleSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: !TEXT_COLUMNS[column] };
}

/** The roles the view and the search keep, in the order asked. */
export function shownRoles(
  roles: ListedRole[],
  options: { chip: string; text: string; sorting: RoleSorting; place?: Place | null },
): ListedRole[] {
  const chip = ROLE_CHIPS.find((each) => each.key === options.chip);
  const { place, text } = options;
  const kept = roles.filter(
    (role) => (chip?.keeps(role) ?? true) && (!place || isAt(role, place)) && matchesSearch(role, text),
  );
  return sortRoles(kept, options.sorting);
}

/** The role to close first, in problems-first order: the first with a warning; undefined with none. */
export function leadingRole(roles: ListedRole[]): ListedRole | undefined {
  return sortRoles(roles, FIRST_SORT).find((role) => role.findings.some((finding) => finding.level === "warn"));
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: RoleListing): RoleListStep | null {
  return ROLE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/iam/roles for a step. */
export function listAddress(step: RoleListStep, refresh = false): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  return `api/${IAM}/roles?${query.toString()}`;
}

export interface RoleStepLine {
  step: RoleListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<RoleListStep, { label: string; title: string }> = {
  list: { label: "Roles", title: "Every role, who can use it and its own policies" },
  policies: { label: "AWS's policies", title: "What the policies AWS writes allow, each read once" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: RoleListStep[], reading: RoleListStep | null, failed: boolean): RoleStepLine[] {
  return ROLE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** What an empty table says. */
export function emptyWords(listing: RoleListing, text: string): string {
  if (!listing.roles.length) return "No roles in this account.";
  return text ? `No role matches '${text}'.` : "No role in this view.";
}

/** The map's columns, from the door hardest to walk through to the one that's open. */
export const EXPOSURES: { key: Exposure; label: string; about: string }[] = [
  { key: "services", label: "AWS services", about: "your code and jobs, running as it" },
  { key: "people", label: "People and roles here", about: "users, roles and sign-ins of this account" },
  { key: "outside", label: "Another account", about: "someone else decides who" },
  { key: "anyone", label: "Anyone", about: "nothing keeps the world out" },
];

/** The map's rows, from the most it can do to the least. */
export const POWERS: { key: Power; label: string; about: string }[] = [
  { key: "anything", label: "Anything", about: "an administrator, or able to become one" },
  { key: "service", label: "A whole service", about: "every action, on everything in it" },
  { key: "change", label: "Change things", about: "write, change or delete some" },
  { key: "look", label: "Read or run", about: "nothing it can change" },
];

/** How red each of the map's cells is, in percent: a powerful role is worst behind an open door. */
const HEAT: Record<Power, Partial<Record<Exposure, number>>> = {
  anything: { services: 13, people: 5, outside: 20, anyone: 28 },
  service: { services: 6, outside: 13, anyone: 22 },
  change: { outside: 6, anyone: 17 },
  look: { outside: 2, anyone: 10 },
};

/** A cell of the map: who can get in, and how much they can do then. */
export interface Place {
  exposure: Exposure;
  power: Power;
}

/** How much of its red an empty cell keeps: enough to show where the danger lies, and no more. */
const EMPTY_SHARE = 0.25;

/** How red a cell is, in percent: an empty one only hints at it, so the ones with roles in them are what's seen. */
export function heatOf({ exposure, power }: Place, isEmpty = false): number {
  return (HEAT[power][exposure] ?? 0) * (isEmpty ? EMPTY_SHARE : 1);
}

/** Whether a role sits in a cell. */
export function isAt(role: ListedRole, place: Place): boolean {
  return role.exposure === place.exposure && role.power === place.power;
}

/** The roles of a cell, the worst first; AWS's own aren't on the map, as there's nothing in them to change. */
export function rolesAt(roles: ListedRole[], place: Place): ListedRole[] {
  return sortRoles(
    roles.filter((role) => !isAwsOwn(role) && isAt(role, place)),
    FIRST_SORT,
  );
}

/** 'Anyone → Change things': a cell in words, for the list it narrows. */
export function placeWords(place: Place): string {
  const who = EXPOSURES.find((each) => each.key === place.exposure)?.label ?? place.exposure;
  const what = POWERS.find((each) => each.key === place.power)?.label ?? place.power;
  return `${who}: ${what.toLowerCase()}`;
}

/** The list in parts when it's sorted by problems: what's worth a look, then the rest. */
export function roleGroups(roles: ListedRole[], sorting: RoleSorting): { label: string; roles: ListedRole[] }[] {
  if (sorting.column !== "problems" || !sorting.descending) return [{ label: "", roles }];
  const groups = [
    { label: "Worth a look", roles: roles.filter(isWorthALook) },
    { label: "Nothing to fix", roles: roles.filter((role) => !isWorthALook(role)) },
  ];
  return groups.filter((group) => group.roles.length);
}

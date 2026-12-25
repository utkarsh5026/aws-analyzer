/**
 * An IAM role's own page (`#/iam/@role/orders-etl`): its tabs, its addresses, the verdict's buttons, the map from who
 * can use it to what it can do, and what's asked of the policy simulator. The account's list of roles is iamList.ts.
 */

import type { ReachLevel, RolePage, RoleUsage, ServiceReach, ServiceUse, Trusted } from "../api/iam";
import { changedAgo } from "./ago";
import { readDenied } from "./denied";
import { pageRoute } from "./route";

export const IAM = "iam";
export const ROLE_KIND = "role";
/** The list of roles' address: #/iam/roles. */
export const ROLE_LIST_PAGE = "roles";
export const OVERVIEW_TAB = "overview";
export const PERMISSIONS_TAB = "permissions";
export const TRUST_TAB = "trust";
export const CHECK_TAB = "check";
export const POLICIES_TAB = "policies";

export interface RoleTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const ROLE_TABS: RoleTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is this role all right, and what should I fix first?",
    shows: [
      "Who can use it and what it can do, as a map",
      "What's too open or too wide, with the command",
      "When it was last used",
    ],
    reads: "IAM: the role, its policies and its last use",
  },
  {
    key: PERMISSIONS_TAB,
    label: "What it can do",
    about: "What can it do in each service, and which of that does it never use?",
    shows: [
      "A line per service: read, use, change or everything",
      "On which things, and by which policy",
      "When it last used each",
    ],
    reads: "IAM's policies and its last-accessed report",
  },
  {
    key: TRUST_TAB,
    label: "Who can use it",
    about: "Who can become this role?",
    shows: ["Services, accounts, people and sign-ins, in words", "What each has to prove", "The trust policy itself"],
    reads: "IAM's trust policy",
  },
  {
    key: CHECK_TAB,
    label: "Can it do this?",
    about: "Would this call be allowed, and if not, what stops it?",
    shows: [
      "IAM's own answer for an action on a thing",
      "Which policy decides",
      "The policy that would allow it, to copy",
    ],
    reads: "IAM's policy simulator, which changes nothing",
  },
  {
    key: POLICIES_TAB,
    label: "Policies",
    about: "What do its policies say, word for word?",
    shows: ["Each policy as JSON", "Whether it's yours, AWS's or written on the role"],
    reads: "IAM's policies",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function roleTabOf(args: Record<string, string>): RoleTab {
  return ROLE_TABS.find((tab) => tab.key === args.tab) ?? (ROLE_TABS[0] as RoleTab);
}

/** A role's page, on a tab (the Overview when ''), with that tab's options. */
export function rolePage(name: string, tab = "", options: Record<string, string> = {}): string {
  const args = tab && tab !== OVERVIEW_TAB ? { tab, ...options } : options;
  return pageRoute(IAM, ROLE_KIND, name, args);
}

/** The Can it do this? tab with a question asked: actions ('s3:GetObject') and what on. */
export function checkPage(name: string, actions: string, resource = ""): string {
  return rolePage(name, CHECK_TAB, resource ? { actions, resource } : { actions });
}

/** GET /api/iam/role, or /usage, what the role used, which IAM takes some seconds to write. */
export function roleAddress(name: string, part: "role" | "usage", refresh = false): string {
  const query = new URLSearchParams({ name });
  if (refresh) query.set("refresh", "true");
  return `api/${IAM}/${part}?${query.toString()}`;
}

/** GET /api/iam/check: whether the role may do `actions` to `resource`. */
export function checkAddress(name: string, actions: string, resource: string): string {
  const query = new URLSearchParams({ name, actions });
  if (resource) query.set("resource", resource);
  return `api/${IAM}/check?${query.toString()}`;
}

/** The verdict's buttons: where the first problem is shown, else what it can do. */
export function verdictLinks(page: RolePage): { label: string; href: string; isPrimary: boolean }[] {
  const { name } = page.role;
  const isAboutTrust = page.trusted.some((each) => each.tone === "bad" || each.tone === "warn");
  const trust = { label: "Who can use it", href: rolePage(name, TRUST_TAB), isPrimary: isAboutTrust };
  const permissions = { label: "What it can do", href: rolePage(name, PERMISSIONS_TAB), isPrimary: !isAboutTrust };
  return isAboutTrust ? [trust, permissions] : [permissions, trust];
}

/** How far up its four steps a level goes: read 1, use 2, change 3, everything 4. */
export function levelSteps(level: ReachLevel): number {
  return { read: 1, use: 2, change: 3, everything: 4 }[level];
}

/** The most boxes either side of the map draws; the rest are a link that says how many. */
export const MOST_USERS = 5;
export const MOST_TILES = 9;
export const EVERY_SERVICE = "*";

/** The first `most` of a side of the map, and how many are left. */
export function firstOf<T>(items: T[], most: number): { shown: T[]; more: number } {
  return { shown: items.slice(0, most), more: Math.max(items.length - most, 0) };
}

/** The code a trusted service's badge goes by: 'lambda.amazonaws.com' -> 'lambda'; '' for what isn't a service. */
export function serviceCode(trusted: Trusted): string {
  return trusted.kind === "service" ? (trusted.name.split(".")[0] ?? "") : "";
}

/** 'acme-raw/* and 2 more', 'anything there'. */
export function whereWords(reach: ServiceReach): string {
  if (reach.is_everywhere) return "anything there";
  const [first = "", ...rest] = reach.where;
  return rest.length ? `${first} and ${rest.length} more` : first;
}

/** Whether it may do everything to everything in a service, with no condition on it. */
export function isUnlimited(reach: ServiceReach): boolean {
  return reach.level === "everything" && reach.is_everywhere && !reach.only.length;
}

/** What IAM says of the role's use of a service, or undefined before that's read or when it has no line for it. */
export function useOf(prefix: string, usage: RoleUsage | null): ServiceUse | undefined {
  return [...(usage?.used ?? []), ...(usage?.unused ?? [])].find((each) => each.prefix === prefix);
}

/** When the role last used a service: '2 h ago', 'never', or '' when that isn't known. */
export function usedWords(prefix: string, usage: RoleUsage | null, now = Date.now()): string {
  const use = useOf(prefix, usage);
  if (!use) return "";
  return use.last_used ? changedAgo(use.last_used, now) : "never";
}

/** Whether the role may use a service and hasn't in the last 90 days, by IAM's report. */
export function isUnused(prefix: string, usage: RoleUsage | null): boolean {
  return Boolean(usage?.unused.some((each) => each.prefix === prefix));
}

/** The services a role that may do anything really used, which is what its next policy has to hold. */
export function reallyUsed(page: RolePage, usage: RoleUsage | null): ServiceUse[] {
  const isAnything = page.reach.some((reach) => reach.prefix === EVERY_SERVICE);
  if (!isAnything) return [];
  return (usage?.used ?? []).filter((use) => !page.reach.some((reach) => reach.prefix === use.prefix));
}

const DAY_MS = 86_400_000;
export const TRACK_DAYS = 90;

/** Where on a track of the last 90 days a use sits, in percent from its start; null for one before it, or never. */
export function trackPlace(lastUsed: string | null | undefined, now = Date.now()): number | null {
  if (!lastUsed) return null;
  const days = (now - Date.parse(lastUsed)) / DAY_MS;
  if (Number.isNaN(days) || days > TRACK_DAYS) return null;
  return 100 - (Math.max(days, 0) / TRACK_DAYS) * 100;
}

/** A wire of the map from a height on one side to a height on the other, over `width`. */
export function wirePath(from: number, to: number, width: number): string {
  const middle = width / 2;
  return `M0,${from.toFixed(1)}C${middle},${from.toFixed(1)} ${middle},${to.toFixed(1)} ${width},${to.toFixed(1)}`;
}

/** What a pasted "not authorized to perform" error asks: the action, on what, and the role it refused; null for other text. */
export function readRefusal(text: string): { action: string; resource: string; role: string } | null {
  const denied = readDenied(text);
  if (!denied) return null;
  const role = denied.who.startsWith("the role ") ? denied.who.slice("the role ".length) : "";
  return { action: denied.action, resource: denied.resource === "*" ? "" : denied.resource, role };
}

const MOST_SUGGESTIONS = 6;
const WHOLE_ACTION = /^[a-z0-9-]+:[A-Za-z0-9]+$/;

/** Questions worth asking of this role, from its own policies: an action it names, on the first thing it names it for. */
export function suggestedChecks(page: RolePage): { action: string; resource: string }[] {
  const found: { action: string; resource: string }[] = [];
  for (const reach of page.reach) {
    const action = reach.actions.find((each) => WHOLE_ACTION.test(each));
    if (!action) continue;
    const resource = reach.resources.find((each) => !/[*?]/.test(each)) ?? "";
    found.push({ action, resource });
  }
  return found.slice(0, MOST_SUGGESTIONS);
}

const POLICY_KINDS: Record<string, string> = {
  inline: "written on this role",
  yours: "your own policy, which other roles may share",
  "AWS's": "AWS writes it, and changes it now and then",
};

/** What a policy's kind means, in a few words. */
export function policyKindWords(kind: string): string {
  return POLICY_KINDS[kind] ?? kind;
}

const HOUR = 3600;

/** How long a session may last: '1 hour', '90 min'. */
export function sessionWords(seconds: number): string {
  if (seconds % HOUR) return `${Math.round(seconds / 60)} min`;
  const hours = seconds / HOUR;
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

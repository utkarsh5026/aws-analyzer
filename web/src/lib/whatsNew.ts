/**
 * What's new after an upgrade: whether the version running is newer than the one this browser last saw, the addresses
 * that ask for its changes, and the few changes worth naming first.
 */

import type { Change, Release, WhatsNew } from "../api/whatsNew";

/** The What's new page's place in the address, #/whats-new: not a catalog service, so the page names it itself. */
export const WHATS_NEW_PAGE = "whats-new";

/** How many releases the page shows at first, and how many more each press of Show earlier adds. */
export const RELEASES_AT_ONCE = 5;

const HIGHLIGHTS = 3;
const VERSION = /^\d+(\.\d+)*/;

/** An upgrade not looked at yet; `since` is the version before it, '' when the browser never kept one. */
export interface Update {
  since: string;
}

function numbersOf(version: string): number[] {
  return VERSION.exec(version)?.[0].split(".").map(Number) ?? [];
}

/** Whether `version` comes after `other`, compared number by number, so 0.10.0 is after 0.9.0. */
export function isNewer(version: string, other: string): boolean {
  const ours = numbersOf(version);
  const theirs = numbersOf(other);
  for (let place = 0; place < Math.max(ours.length, theirs.length); place++) {
    const difference = (ours[place] ?? 0) - (theirs[place] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/**
 * The upgrade to tell someone about, or null: the version running is newer than the one last seen here. A browser that
 * kept no version but has used the page before comes from a release that didn't keep one, so it's told too; someone new
 * isn't.
 */
export function updateFrom(seen: string | null, running: string, hasUsedPage: boolean): Update | null {
  if (!running) return null;
  if (seen) return isNewer(running, seen) ? { since: seen } : null;
  return hasUsedPage ? { since: "" } : null;
}

/** The What's new page's address, with the version its releases are new since. */
export function whatsNewRoute(since: string): string {
  return `#/${WHATS_NEW_PAGE}${since ? `?since=${encodeURIComponent(since)}` : ""}`;
}

/** The server's address for the releases. */
export function whatsNewAddress(since: string, count = RELEASES_AT_ONCE): string {
  return `api/whats-new?${new URLSearchParams({ since, count: String(count) })}`;
}

/** The releases an upgrade brought: every one since the version before it, or only the one running if that's unknown. */
export function releasesBrought(news: WhatsNew): Release[] {
  if (news.since) return news.releases.filter((release) => release.is_new && release.version);
  return news.releases.filter((release) => release.version === news.version);
}

/** How many changes some releases hold. */
export function countChanges(releases: Release[]): number {
  return releases.flatMap((release) => release.groups).reduce((total, group) => total + group.changes.length, 0);
}

/** The first change about each service, then the others, each in the order given. */
function variedFirst(changes: Change[]): Change[] {
  const isFirst = (change: Change, place: number) =>
    changes.findIndex((each) => each.service === change.service) === place;
  return [...changes.filter(isFirst), ...changes.filter((change, place) => !isFirst(change, place))];
}

/** The changes to name first: what was added, a different service each while there are some, then the rest. */
export function highlights(releases: Release[], most = HIGHLIGHTS): Change[] {
  const groups = releases.flatMap((release) => release.groups);
  const added = groups.filter((group) => group.title === "Added");
  const others = groups.filter((group) => group.title !== "Added");
  const changesOf = (some: typeof groups) => variedFirst(some.flatMap((group) => group.changes));
  return [...changesOf(added), ...changesOf(others)].slice(0, most);
}

/** '2026-12-22' as '22 December 2026'. */
export function releaseDate(date: string): string {
  const options = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } as const;
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", options);
}

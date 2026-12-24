/**
 * An S3 bucket's own page (`#/s3/@bucket/demo-lake`): its tabs, each the command whose report draws it (Health,
 * Deleted files, Unfinished uploads) or one the page draws itself from its own endpoint (Connected to,
 * Archive restore, Empty plan), and where a call about this bucket goes on it.
 */

import type { Action } from "../blocks/types";
import { asText } from "./kbPages";
import { pageRoute } from "./route";

export const S3 = "s3";
export const BUCKET_KIND = "bucket";
export const HEALTH_TAB = "health";
export const CONNECTED_TAB = "connected";
export const DELETED_TAB = "deleted";
export const UPLOADS_TAB = "uploads";
export const RESTORE_TAB = "restore";
export const EMPTY_TAB = "empty";

/** One tab of a bucket's page: what the address calls it, what it says, and what draws it. */
export interface BucketTab {
  key: string;
  label: string;
  /** The command whose report draws it, '' for a tab the page draws itself. */
  command: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  /** What's on it, a few words each. */
  shows: string[];
  /** Where it reads from. */
  reads: string;
  /** Whether its command takes the bucket as an s3:// address rather than a name. */
  takesUri: boolean;
}

export const BUCKET_TABS: BucketTab[] = [
  {
    key: HEALTH_TAB,
    label: "Health",
    command: "bucket_info",
    about: "Is this bucket safe, and what does it cost?",
    shows: ["Public access, policy and encryption in words", "Size and cost from CloudWatch", "What to fix first"],
    reads: "The bucket's settings and CloudWatch's daily numbers",
    takesUri: false,
  },
  {
    key: CONNECTED_TAB,
    label: "Connected to",
    command: "",
    about: "What does this bucket feed, and does it get there?",
    shows: ["Functions, queues, topics and rules its events reach", "Where its copies and logs go", "What's broken"],
    reads: "The bucket's settings, and each target's policy",
    takesUri: true,
  },
  {
    key: DELETED_TAB,
    label: "Deleted files",
    command: "deleted",
    about: "Which deleted files can still come back?",
    shows: ["Files hidden by a delete marker", "When each was deleted", "The call that brings one back"],
    reads: "The bucket's versions (ListObjectVersions)",
    takesUri: true,
  },
  {
    key: UPLOADS_TAB,
    label: "Unfinished uploads",
    command: "uploads",
    about: "Am I paying for uploads that never finished?",
    shows: ["Every unfinished multipart upload", "What its parts cost a month", "The rule that clears them"],
    reads: "ListMultipartUploads and ListParts",
    takesUri: true,
  },
  {
    key: RESTORE_TAB,
    label: "Archive restore",
    command: "",
    about: "What will it cost, and how long, to get archived files back?",
    shows: ["Each retrieval speed's price and wait", "The restore commands to run", "Files already restored"],
    reads: "The folder's listing and HeadObject on restored files",
    takesUri: true,
  },
  {
    key: EMPTY_TAB,
    label: "Empty plan",
    command: "",
    about: "How do I empty this bucket safely so it can be deleted?",
    shows: ["What's in it, versions and uploads too", "The cheapest way to empty it", "What to check first"],
    reads: "CloudWatch, the bucket's settings and CloudTrail's trails",
    takesUri: true,
  },
];

/** Options the page reads itself, never passed to a tab's command. */
const PAGE_ONLY = new Set(["tab", "prefix", "tier", "days", "pick"]);

/** The tab an address names, the first when it names none or one there isn't. */
export function bucketTabOf(args: Record<string, string>): BucketTab {
  return BUCKET_TABS.find((tab) => tab.key === args.tab) ?? (BUCKET_TABS[0] as BucketTab);
}

/** A bucket's page, on a tab (the first when '') with options for it. */
export function bucketPage(name: string, tab = "", options: Record<string, string> = {}): string {
  const isFirst = !tab || tab === HEALTH_TAB;
  return pageRoute(S3, BUCKET_KIND, name, isFirst ? options : { tab, ...options });
}

/** The browser, open at the bucket's top (or a folder in it). */
export function browsePage(name: string, prefix = ""): string {
  const uri = `s3://${name}/${prefix}`;
  return `#/${S3}/browse?${new URLSearchParams({ uri }).toString()}`;
}

/** A tab's command's form texts: the bucket as its command takes it, then the address's own options. */
export function bucketCommandArguments(
  name: string,
  tab: BucketTab,
  args: Record<string, string>,
): Record<string, string> {
  const options = Object.entries(args).filter(([key]) => !PAGE_ONLY.has(key));
  const bucket = tab.takesUri ? { uri: `s3://${name}/` } : { bucket: name };
  return { ...bucket, ...Object.fromEntries(options) };
}

/** The bucket an s3:// address or a bare name names: 's3://demo-lake/raw/' -> 'demo-lake'. */
export function bucketOf(text: string): string {
  const withoutScheme = text.replace(/^s3:\/\//, "");
  return withoutScheme.split("/")[0] ?? "";
}

/**
 * Where a call goes on `name`'s page: bucket_info('demo-lake') -> Health, deleted('s3://demo-lake/') -> Deleted
 * files, uploads(...) -> Unfinished uploads; null for a call about another bucket, a folder inside it, or a command
 * with no tab.
 */
export function bucketPageForAction(name: string, action: Action): string | null {
  const tab = BUCKET_TABS.find((each) => each.command && each.command === action.command);
  const first = asText(action.args?.[0] ?? action.kwargs?.bucket ?? action.kwargs?.uri);
  if (!tab || !first || action.cli) return null;
  const isWholeBucket = first === name || first === `s3://${name}` || first === `s3://${name}/`;
  return isWholeBucket ? bucketPage(name, tab.key) : null;
}

export const WHY403_PAGE = "why403";

/** Why 403? for `uri` (and an action and a role, when given), not run until asked. */
export function why403Page(uri: string, options: Record<string, string> = {}): string {
  const filled = Object.entries({ uri, ...options }).filter(([, value]) => value !== "");
  return `#/${S3}/${WHY403_PAGE}?${new URLSearchParams(filled).toString()}`;
}

/**
 * The S3 browser's Analytics, the same folder or bucket looked at whole rather than file by file: its looks (what
 * takes the space, the biggest and newest files, copies, old versions, a lifecycle rule tried out, two folders
 * compared, what's inside the files), their addresses (`#/s3/browse?uri=...&view=analytics&look=duplicates`), and
 * where an S3 command goes now that the browser has no menu of them beside it.
 */

import type { Action } from "../blocks/types";
import { bucketOf, bucketPage, DELETED_TAB, HEALTH_TAB, S3, UPLOADS_TAB } from "./bucketPages";
import { browseRoute, parentUri } from "./folder";
import { asText } from "./kbPages";
import { routeFor } from "./route";

export const ANALYTICS_VIEW = "analytics";
export const SPACE_LOOK = "space";
export const FILES_LOOK = "files";
export const DUPLICATES_LOOK = "duplicates";
export const VERSIONS_LOOK = "versions";
export const RULE_LOOK = "rule";
export const COMPARE_LOOK = "compare";
export const INSIDE_LOOK = "inside";

/** One look at a folder: what the address calls it, what it answers and what it reads. */
export interface AnalyticsLook {
  key: string;
  label: string;
  /** What it answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

const LISTING_ONLY = "names, sizes and dates of every file below it, never a file's contents";

export const ANALYTICS_LOOKS: AnalyticsLook[] = [
  {
    key: SPACE_LOOK,
    label: "Space and cost",
    about: "What takes the space here, and what does it cost?",
    shows: [
      "The folder two levels down as a map, by age, class or type",
      "What each class costs, and when it was written",
      "What to fix, and what it saves",
    ],
    reads: LISTING_ONLY,
  },
  {
    key: FILES_LOOK,
    label: "Biggest and newest",
    about: "Which files stand out?",
    shows: ["Every file placed by size and age", "The files of any spot", "The largest, newest and oldest"],
    reads: LISTING_ONLY,
  },
  {
    key: DUPLICATES_LOOK,
    label: "Duplicates",
    about: "Which files are stored twice, and what do the copies cost?",
    shows: [
      "Which folders hold each other's copies",
      "Every group, to tick what goes",
      "A script that deletes what you ticked",
    ],
    reads: "names, sizes and checksums; file contents only when you ask",
  },
  {
    key: VERSIONS_LOOK,
    label: "Old versions",
    about: "How much space do replaced and deleted files still take?",
    shows: [
      "Each file's versions through time",
      "What keeping fewer would free, as you drag",
      "The rule that clears them",
    ],
    reads: "the bucket's versions (ListObjectVersions)",
  },
  {
    key: RULE_LOOK,
    label: "Try a rule",
    about: "What would a lifecycle rule move, delete and save?",
    shows: ["The files by age, with days to drag", "What it saves, to every storage class", "The command that adds it"],
    reads: LISTING_ONLY,
  },
  {
    key: COMPARE_LOOK,
    label: "Compare",
    about: "How is this folder different from another one?",
    shows: [
      "Both sides, subfolder by subfolder",
      "What changed, and which copy is newer",
      "The command that brings them in line",
    ],
    reads: "names, sizes and checksums in both folders",
  },
  {
    key: INSIDE_LOOK,
    label: "Inside the files",
    about: "What's in these files: pages, rows, columns, sizes?",
    shows: [
      "A square per file, coloured by what's wrong",
      "Scanned, locked and misnamed files",
      "Which tables lack which columns",
    ],
    reads: "the part each format needs of the first 200 files, 1 GB at most",
  },
];

/** The look an address names, the first when it names none or one there isn't. */
export function lookOf(args: Record<string, string>): AnalyticsLook {
  return ANALYTICS_LOOKS.find((look) => look.key === args.look) ?? (ANALYTICS_LOOKS[0] as AnalyticsLook);
}

/** Whether the browser's address asks for Analytics rather than the files. */
export function isAnalytics(args: Record<string, string>): boolean {
  return args.view === ANALYTICS_VIEW;
}

/** Analytics of a folder ('' for every bucket), on a look (the first when '') with options for it. */
export function analyticsRoute(uri: string, look = "", options: Record<string, string> = {}): string {
  const isFirst = !look || look === SPACE_LOOK;
  return routeFor(S3, "browse", { uri, view: ANALYTICS_VIEW, look: isFirst ? "" : look, ...options });
}

/** The options in the address that are the look's own, without where the page is. */
export function lookOptions(args: Record<string, string>): Record<string, string> {
  const { uri: _uri, file: _file, deep: _deep, view: _view, look: _look, ...options } = args;
  return options;
}

export interface Crumb {
  label: string;
  uri: string;
}

/** 's3://b/x/y/' -> All buckets, b, x, y, each with what it opens, as the server's listing gives them. */
export function crumbsOf(uri: string): Crumb[] {
  const root = { label: "All buckets", uri: "" };
  const match = /^s3:\/\/([^/]+)\/(.*)$/.exec(uri);
  if (!match) return [root];
  const [, bucket = "", key = ""] = match;
  const crumbs = [root, { label: bucket, uri: `s3://${bucket}/` }];
  let path = "";
  for (const part of key ? key.replace(/\/$/, "").split("/") : []) {
    path += `${part}/`;
    crumbs.push({ label: part || "(no name)", uri: `s3://${bucket}/${path}` });
  }
  return crumbs;
}

/** The parameters each S3 command takes in order, for a call written without their names. */
const IN_ORDER: Record<string, string[]> = {
  bucket_info: ["bucket"],
  policy: ["bucket"],
  largest: ["uri", "n"],
  newest: ["uri", "n"],
  oldest: ["uri", "n"],
  compare: ["uri_a", "uri_b"],
  preview: ["uri", "n"],
};
const RANKINGS = new Set(["largest", "newest", "oldest"]);
const ONE_FILE = new Set(["head", "preview", "document", "link", "history"]);
const LOOK_OF_COMMAND: Record<string, string> = {
  summary: SPACE_LOOK,
  tree: SPACE_LOOK,
  duplicates: DUPLICATES_LOOK,
  versions: VERSIONS_LOOK,
  what_if: RULE_LOOK,
  file_details: INSIDE_LOOK,
};
/** The options a look reads from the address, of the ones its command takes. */
const KEPT_OPTIONS: Record<string, string[]> = {
  duplicates: ["method"],
  what_if: ["move_after", "to", "delete_after"],
};

/** S3's commands with a place in the browser or on a bucket's page, which no menu lists any more. */
export const S3_COMMANDS = [
  "buckets",
  "overview",
  "ls",
  "find",
  "bucket_info",
  "policy",
  "deleted",
  "uploads",
  "compare",
  ...RANKINGS,
  ...ONE_FILE,
  ...Object.keys(LOOK_OF_COMMAND),
];

function asUri(text: string): string {
  return text.startsWith("s3://") ? text : `s3://${text}`;
}

function asFolder(text: string): string {
  const uri = asUri(text);
  return uri.endsWith("/") ? uri : `${uri}/`;
}

function filePlace(uri: string): string {
  const file = asUri(uri);
  return browseRoute({ uri: parentUri(file) || asFolder(file), file });
}

function bucketTabPlace(command: string, args: Record<string, string>): string {
  const tab = command === "deleted" ? DELETED_TAB : command === "uploads" ? UPLOADS_TAB : HEALTH_TAB;
  const about = args.bucket ?? args.uri ?? "";
  const bucket = bucketOf(about);
  const isInside = asFolder(about) !== `s3://${bucket}/`;
  return bucketPage(bucket, tab, isInside && tab !== HEALTH_TAB ? { uri: asFolder(about) } : {});
}

function kept(command: string, args: Record<string, string>): Record<string, string> {
  const names = KEPT_OPTIONS[command] ?? [];
  return Object.fromEntries(names.flatMap((name) => (args[name] ? [[name, args[name] as string]] : [])));
}

/**
 * Where an S3 command's address or call goes: summary's to Analytics, largest's to its files there, preview's to the
 * file in the browser, bucket_info's to the bucket's page. A lifecycle rule and a comparison open
 * filled in; what reads files' contents waits to be asked. Null for a command with no place, or one that
 * doesn't say what it's about.
 */
export function s3PlaceOfCommand(command: string, args: Record<string, string>): string | null {
  if (command === "overview") return analyticsRoute("");
  if (command === "buckets") return browseRoute({});
  if (command === "compare" && args.uri_a && args.uri_b)
    return analyticsRoute(asFolder(args.uri_a), COMPARE_LOOK, { other: asFolder(args.uri_b) });
  if (["bucket_info", "policy", "deleted", "uploads"].includes(command))
    return args.bucket || args.uri ? bucketTabPlace(command, args) : null;
  if (!args.uri) return null;
  if (command === "ls") return browseRoute({ uri: asFolder(args.uri) });
  if (RANKINGS.has(command))
    return analyticsRoute(asFolder(args.uri), FILES_LOOK, { ranking: command, n: args.n ?? "" });
  if (ONE_FILE.has(command)) return filePlace(args.uri);
  const look = LOOK_OF_COMMAND[command];
  if (!look) return null;
  return analyticsRoute(asFolder(args.uri), look, kept(command, args));
}

/** Where a call in a report goes (`what_if('s3://lake/', move_after=30)`), or null to run it where it is. */
export function s3PlaceOfCall(action: Action): string | null {
  if (!action.command || action.cli) return null;
  const names = IN_ORDER[action.command] ?? ["uri"];
  const args: Record<string, string> = {};
  for (const [index, value] of (action.args ?? []).entries()) {
    const name = names[index];
    const text = asText(value);
    if (!name || !text) return null;
    args[name] = text;
  }
  for (const [name, value] of Object.entries(action.kwargs ?? {})) {
    const text = asText(value);
    if (!text) return null;
    args[name] = text;
  }
  return s3PlaceOfCommand(action.command, args);
}

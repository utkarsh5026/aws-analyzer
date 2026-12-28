/**
 * What a page shows, as the agent's focus (the pure side of the Ask drawer, ui/agent/AskDrawer.tsx): worked out
 * from the address alone, so the drawer knows a function's page and its tab, the file open in its Code tab, the run
 * picked in Logs, an S3 folder or file, a knowledge base and its file, and any other service's thing, run or list
 * (lib/focusPlaces.ts). The server checks it and tells the model
 * (a question's `focus`, api/agent.ts), the way the notebook's ✦ Ask drawer tells it what an explorer window shows. Also
 * the thing a command runs on there (`target`) and the place a link in an answer opens: on this page when it's about
 * this thing, else in a new tab.
 */

import { aboutThing } from "./agentSessions";
import { BUCKET_KIND, BUCKET_TABS, S3 } from "./bucketPages";
import { FILE_KIND, uriOfPage } from "./filePage";
import { listPlace, pickedParts, runPlace, sinceWords, type ThingPlace, thingPlace } from "./focusPlaces";
import { parentUri } from "./folder";
import { BEDROCK_KB, KB_KIND, KB_TABS } from "./kbPages";
import { FIRST_TAB, FUNCTION_KIND, FUNCTION_TABS, LAMBDA } from "./pages";
import { parseRoute, type Route } from "./route";
import { RUN_KIND, shortRun } from "./runPage";
import { ANALYTICS_VIEW, isAnalytics, lookOf } from "./s3Analytics";

const BROWSE_PAGE = "browse";
const BUCKETS_TITLE = "Buckets";

/** The ready-made checks that lead on a kind of page, being about what it shows: Code's is explaining the code. */
const LEADING_CHECKS: Record<string, string[]> = {
  function: ["explain", "health"],
  code: ["explain-code", "explain"],
  errors: ["why-failing", "what-changed"],
  changes: ["what-changed", "why-failing"],
  run: ["why-failing"],
  logs: ["why-failing", "unusual"],
  performance: ["slow", "throttles"],
  folder: ["explain", "where-space-goes", "recent-uploads"],
  file: ["trigger-check", "recent-uploads"],
  knowledge_base: ["sync-status", "explain"],
  files: ["sync-status"],
  syncs: ["sync-status"],
  machine: ["health", "explain"],
  execution: ["failed-runs", "explain"],
  executions: ["failed-runs"],
  failures: ["failed-runs"],
};
const SHORT_ID = 8;
const S3_PREFIX = "s3://";

export interface FocusPart {
  /** What it is: 'function', 'tab', 'file', 'request_id', 'folder'. */
  key: string;
  /** The thing itself: a name, an s3:// path, a request ID. */
  value: string;
  /** How a person reads it: 'orders-etl', 'Code tab', 'run c0ffee00'. */
  text: string;
}

export interface PageFocus {
  /** The page's service, a catalog key ('lambda_functions'). */
  service: string;
  /** What the page is on, as the agent's focus names it: 'function', 'errors', 'code', 'run', 'folder', 'file', ... */
  kind: string;
  region: string;
  parts: FocusPart[];
  /** The thing the agent's commands run on here: the function, bucket or knowledge base. */
  target: string;
  /** What the drawer says it's about, in a word or two: 'orders-etl', 'acme-raw/incoming/'. */
  title: string;
}

/** The last part of a path, for how a person reads a file: 'src/app/handler.py' -> 'handler.py'. */
function baseName(path: string): string {
  return path.replace(/\/$/, "").split("/").at(-1) || path;
}

function part(key: string, value: string, text = value): FocusPart {
  return { key, value, text };
}

function regionParts(args: Record<string, string>): FocusPart[] {
  return args.region ? [part("region", args.region)] : [];
}

function tabPart(label: string): FocusPart {
  return part("tab", label.toLowerCase(), `${label} tab`);
}

/** What a function's tab shows beyond the function: the time read, the run picked, the file and line open. */
function functionTabParts(tab: string, args: Record<string, string>): FocusPart[] {
  const parts: FocusPart[] = [];
  if (args.since) parts.push(part("range", args.since, sinceWords(args.since)));
  if (tab === "logs" && args.request)
    parts.push(part("request_id", args.request, `run ${args.request.slice(0, SHORT_ID)}`));
  if (tab === "logs" && args.search) parts.push(part("search", args.search));
  if (tab === "code" && args.file) parts.push(part("file", args.file, baseName(args.file)));
  if (tab === "code" && args.file && args.line) parts.push(part("line", args.line, `line ${args.line}`));
  if (tab === "changes" && args.old) parts.push(part("old_version", args.old, `from ${args.old}`));
  if (tab === "changes" && args.new) parts.push(part("new_version", args.new, `to ${args.new}`));
  if (tab === "code" && args.symbol) parts.push(part("symbol", args.symbol));
  return parts;
}

/** The kind a function's tab is, as the explorer's focus names it (Cost reads as the function as a whole). */
function functionKind(tab: string, args: Record<string, string>): string {
  if (tab === "logs") return args.request ? "run" : "logs";
  if (tab === "errors" || tab === "performance" || tab === "code" || tab === "changes") return tab;
  return "function";
}

function functionFocus(route: Route): PageFocus {
  const tabKey = route.args.tab || FIRST_TAB;
  const tab = FUNCTION_TABS.find((each) => each.key === tabKey) ?? FUNCTION_TABS[0];
  const parts = [part("function", route.name), ...regionParts(route.args)];
  if (tab) parts.push(tabPart(tab.label));
  parts.push(...functionTabParts(tabKey, route.args));
  return {
    service: LAMBDA,
    kind: functionKind(tabKey, route.args),
    region: route.args.region ?? "",
    parts,
    target: route.name,
    title: route.name,
  };
}

/** One run's page: about its function, with the run picked. */
function runFocus(route: Route): PageFocus {
  const name = route.args.function ?? "";
  const parts = [part("function", name), ...regionParts(route.args)];
  parts.push(part("request_id", route.name, `run ${shortRun(route.name)}`));
  return { service: LAMBDA, kind: "run", region: route.args.region ?? "", parts, target: name, title: "this run" };
}

function bucketFocus(route: Route): PageFocus {
  const tab = BUCKET_TABS.find((each) => each.key === route.args.tab) ?? BUCKET_TABS[0];
  const parts = [part("folder", `${S3_PREFIX}${route.name}/`, route.name)];
  if (tab) parts.push(tabPart(tab.label));
  return { service: S3, kind: "folder", region: "", parts, target: route.name, title: route.name };
}

/** A file the browser has open, as an s3:// path: as given, or a key under the folder. */
function fileUri(folder: string, file: string): string {
  if (file.startsWith(S3_PREFIX)) return file;
  const bucket = folder.slice(S3_PREFIX.length).split("/")[0] ?? "";
  return `${S3_PREFIX}${bucket}/${file}`;
}

function bucketOf(uri: string): string {
  return uri.startsWith(S3_PREFIX) ? (uri.slice(S3_PREFIX.length).split("/")[0] ?? "") : "";
}

/** Every bucket, before one is opened. */
function bucketsFocus(): PageFocus {
  const parts = [part("list", "buckets", BUCKETS_TITLE)];
  return { service: S3, kind: "buckets", region: "", parts, target: "", title: BUCKETS_TITLE };
}

function browseFocus(route: Route): PageFocus {
  const folder = route.args.uri ?? "";
  if (!folder.startsWith(S3_PREFIX) || folder === S3_PREFIX) return bucketsFocus();
  const title = folder.slice(S3_PREFIX.length);
  const parts = [part("folder", folder, title)];
  const bucket = bucketOf(folder);
  if (isAnalytics(route.args)) parts.push(part("tab", ANALYTICS_VIEW, `Analytics · ${lookOf(route.args).label}`));
  if (!route.args.file) return { service: S3, kind: "folder", region: "", parts, target: bucket, title };
  const file = fileUri(folder, route.args.file);
  parts.push(part("file", file, baseName(file)));
  return { service: S3, kind: "file", region: "", parts, target: bucket, title: baseName(file) };
}

/** A file's own page: the same as the browser with the file open. */
function fileFocus(route: Route): PageFocus {
  const uri = uriOfPage(route.name);
  return browseFocus({ ...route, args: { uri: parentUri(uri), file: uri } });
}

function kbFocus(route: Route): PageFocus {
  const tabKey = route.args.tab ?? "";
  const tab = KB_TABS.find((each) => each.key === tabKey) ?? KB_TABS[0];
  const parts = [part("knowledge_base", route.name)];
  if (tab) parts.push(tabPart(tab.label));
  const base = { service: BEDROCK_KB, region: "", target: route.name, title: route.name };
  if (route.args.file) {
    parts.push(part("file", route.args.file, baseName(route.args.file)));
    return { ...base, kind: "file", parts };
  }
  const kind = tabKey === "files" || tabKey === "syncs" ? tabKey : "knowledge_base";
  return { ...base, kind, parts };
}

/** A thing's page: the thing, its tab, and what's picked on it. A machine with an execution picked is about that. */
function thingFocus(route: Route, place: ThingPlace): PageFocus {
  const tab = place.tabs.find((each) => each.key === route.args.tab) ?? place.tabs[0];
  const parts = [part(place.key, route.name), ...regionParts(route.args)];
  if (tab) parts.push(tabPart(tab.label));
  parts.push(...pickedParts(route.args));
  const tabKind = place.kinds?.[tab?.key ?? ""];
  const own = place.key === "state_machine" ? "machine" : place.key;
  const kind = tabKind === "executions" && route.args.execution ? "execution" : (tabKind ?? own);
  const base = { service: route.service, region: route.args.region ?? "", target: route.name, title: route.name };
  return { ...base, kind, parts };
}

/** One run of a thing on a page of its own (an execution, a job's run): about the thing, with the run picked. */
function oneRunFocus(route: Route): PageFocus | null {
  const place = runPlace(route);
  const owner = place ? (route.args[place.owner] ?? "") : "";
  if (!place || !owner) return null;
  const { [place.owner]: _, ref: __, ...picked } = route.args;
  const tab = place.tabs.find((each) => each.key === route.args.view);
  const parts = [part(place.ownerKey, owner), part(place.key, route.name)];
  if (tab) parts.push(tabPart(tab.title));
  parts.push(...pickedParts(picked));
  return { service: route.service, kind: place.key, region: "", parts, target: owner, title: route.name };
}

function listFocus(route: Route): PageFocus | null {
  const place = listPlace(route);
  if (!place) return null;
  const parts = [part("list", place.kind, place.title), ...regionParts(route.args), ...pickedParts(route.args)];
  const region = route.args.region ?? "";
  return { service: route.service, kind: place.kind, region, parts, target: "", title: place.title };
}

/** What the page at a route shows, as the agent's focus; null on a page the panel isn't offered on. */
export function pageFocus(route: Route): PageFocus | null {
  if (!route.name && route.service === S3 && (!route.command || route.command === BROWSE_PAGE))
    return browseFocus(route);
  if (!route.name) return listFocus(route);
  if (route.service === LAMBDA && route.command === `@${FUNCTION_KIND}`) return functionFocus(route);
  if (route.service === LAMBDA && route.command === `@${RUN_KIND}` && route.args.function) return runFocus(route);
  if (route.service === S3 && route.command === `@${BUCKET_KIND}`) return bucketFocus(route);
  if (route.service === S3 && route.command === `@${FILE_KIND}`) return fileFocus(route);
  if (route.service === BEDROCK_KB && route.command === `@${KB_KIND}`) return kbFocus(route);
  const place = thingPlace(route);
  return place ? thingFocus(route, place) : oneRunFocus(route);
}

/** A thing the page shows without its address naming it, and the kind of focus it makes. */
export interface ShownThing {
  kind: string;
  part: FocusPart;
}

/** The focus with a thing the page picked by itself (the newest failed execution): about that, as if it were clicked. */
export function withShown(focus: PageFocus, shown: ShownThing | null): PageFocus {
  if (!shown || focus.parts.some((each) => each.key === shown.part.key)) return focus;
  return { ...focus, kind: shown.kind, parts: [...focus.parts, shown.part] };
}

/** Whether an address is on the same thing's page as the focus (another tab of it): a link there opens in place. */
export function isOnSamePage(focus: PageFocus, address: string): boolean {
  const there = pageFocus(parseRoute(address));
  return Boolean(there) && there?.service === focus.service && there.target === focus.target;
}

/** The name a session about a focus is found again by: its thing, or which of the service's lists it is. */
export function aboutFocus(focus: PageFocus): string {
  return aboutThing(focus.service, focus.target || `(${focus.kind})`);
}

const HEAD_KEYS = new Set(["tab", "list", "region"]);

/** Where on the thing's page the panel sits beside: its tab ('Logs'), '' on a page with none. */
export function whereOf(focus: PageFocus): string {
  const text = focus.parts.find((each) => each.key === "tab")?.text ?? "";
  return text.replace(/ tab$/, "");
}

/** What the question box shows as tags: what's picked or narrowed on the page, not the thing and tab its head names. */
export function tagsOf(focus: PageFocus): FocusPart[] {
  return focus.parts.filter(
    (each) => !HEAD_KEYS.has(each.key) && each.text !== focus.title && each.value !== focus.target,
  );
}

/** One part, as a tag that's left out or added is known by. */
export function partId({ key, value }: FocusPart): string {
  return `${key}|${value}`;
}

/** The most parts the server takes with a question. */
const PARTS_MOST = 12;

/** What a question is asked with: the page's parts without the tags left out, then the things pointed at. */
export function partsAsked(focus: PageFocus, leftOut: Set<string>, added: FocusPart[]): FocusPart[] {
  const kept = focus.parts.filter((each) => !leftOut.has(partId(each)));
  const ids = new Set(kept.map(partId));
  return [...kept, ...added.filter((each) => !ids.has(partId(each)))].slice(0, PARTS_MOST);
}

/** The checks in the order the drawer offers them: the ones about what the page shows first, then the rest as listed. */
export function checksFirst<T extends { name: string }>(checks: T[], focus: PageFocus): T[] {
  const leading = LEADING_CHECKS[focus.kind] ?? [];
  const place = (check: T) => {
    const at = leading.indexOf(check.name);
    return at < 0 ? leading.length : at;
  };
  return checks
    .map((check, order) => ({ check, order }))
    .sort((one, other) => place(one.check) - place(other.check) || one.order - other.order)
    .map((each) => each.check);
}

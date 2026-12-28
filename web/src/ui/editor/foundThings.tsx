/**
 * What can be opened in the code editor, found from what's typed: functions and state machines by their names (read once
 * for the session), S3 files listed since the page was opened by part of their name, and any other by its path, a folder
 * at a time ('s3://acme/raw/'). An ARN or console link pasted works as the name it holds.
 */

import { Folder, SquareFunction, Workflow } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { BrowsedEntry, FolderPage, LookedUp, Resource, ResourceIndex } from "../../api/types";
import { functionAsked, MOST_FUNCTIONS, relatedFirst } from "../../lib/codeWorkspace";
import {
  isFunctionThing,
  isTextFile,
  machineAsked,
  machineThing,
  placeOfUri,
  readS3Typed,
  thingKind,
  uriOf,
} from "../../lib/editorThings";
import { browseRoute } from "../../lib/folder";
import { LAMBDA } from "../../lib/pages";
import { s3Place } from "../../lib/pasted";
import { humanSize } from "../../lib/progress";
import { rankResources } from "../../lib/search";
import { indexes, keepIndex, openInNewTab } from "../../state";
import { SmallTrouble } from "../nim/Said";
import { seenFiles } from "../s3/seenFiles";
import { useRead, useReads } from "../useRead";
import type { Found, Item, PaletteProps } from "./paletteItems";
import { forgetS3Text } from "./useS3Texts";

const STEPFUNCTIONS = "stepfunctions";
const S3 = "s3";

export type Wanted = "all" | typeof LAMBDA | typeof STEPFUNCTIONS | typeof S3;

export const WANTED: { key: Wanted; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: LAMBDA, label: "Lambda" },
  { key: STEPFUNCTIONS, label: "Step Functions" },
  { key: S3, label: "S3" },
];

const OPEN_SECTION = "Open already";
const FUNCTION_SECTION = "Lambda functions";
const MACHINE_SECTION = "State machines";
const FILE_SECTION = "S3 files";
const THING_KEYS = "Enter opens · Ctrl Enter opens beside · Shift Enter adds it and goes on · Esc closes";
const FOLDER_KEYS = "Enter opens the file or goes into the folder · Ctrl Enter opens beside · Esc closes";
const S3_NOTE =
  "S3: the buckets, and files you've listed in this visit. For any other, type its path: s3://bucket/folder/";
/** How many of each kind are listed when all of them are. */
const MOST_EACH = 6;
const MOST_LISTED = 60;
const TYPING_PAUSE_MS = 200;

interface Names {
  index: ResourceIndex | undefined;
  error: string;
}

/** The names each service's search has read; the ones needed are read the first time. */
export interface ThingNames {
  functions: Names;
  machines: Names;
  buckets: Names;
}

export function useThingNames(isWanted: boolean, withBuckets: boolean): ThingNames {
  const services = withBuckets ? [LAMBDA, STEPFUNCTIONS, S3] : [LAMBDA, STEPFUNCTIONS];
  const address = (service: string) => `api/resources/${service}`;
  const missing = isWanted ? services.filter((service) => !indexes.value.has(service)) : [];
  const reads = useReads<ResourceIndex>(missing.map(address));
  const isIn = missing.filter((service) => reads.get(address(service))?.data);
  useEffect(() => {
    for (const service of isIn) {
      const read = reads.get(address(service))?.data;
      if (read) keepIndex(read);
    }
  }, [isIn.join(",")]);
  const names = (service: string): Names => {
    const read = reads.get(address(service));
    return { index: indexes.value.get(service) ?? read?.data ?? undefined, error: read?.error ?? "" };
  };
  return { functions: names(LAMBDA), machines: names(STEPFUNCTIONS), buckets: names(S3) };
}

function isOpen({ open }: PaletteProps, of: string): boolean {
  return open.some((each) => each.of === of);
}

function isFull({ open }: PaletteProps): boolean {
  return open.length >= MOST_FUNCTIONS;
}

/** A function or state machine as a line of the box. */
function thingItem(props: PaletteProps, of: string, { name, detail }: Resource): Item {
  const isFunction = isFunctionThing(of);
  const item: Item = {
    key: `thing-${of}`,
    icon: isFunction ? SquareFunction : Workflow,
    service: isFunction ? "lambda" : STEPFUNCTIONS,
    section: isFunction ? FUNCTION_SECTION : MACHINE_SECTION,
    label: name,
    detail,
    add: () => props.onKeep(of),
    run: (isBeside) => props.onAdd(of, isBeside),
  };
  return isOpen(props, of) ? { ...item, section: OPEN_SECTION, add: null } : item;
}

export function foundFunctions(props: PaletteProps, { functions }: ThingNames, text: string, most: number): Item[] {
  const { open, shown } = props;
  const near = isFunctionThing(shown) ? shown : (open.find(({ of }) => isFunctionThing(of))?.of ?? "");
  return rankResources(relatedFirst(functions.index?.resources ?? [], near), functionAsked(text), most).map((each) =>
    thingItem(props, each.name, each),
  );
}

export function foundMachines(props: PaletteProps, { machines }: ThingNames, text: string, most: number): Item[] {
  return rankResources(machines.index?.resources ?? [], machineAsked(text), most).map((each) =>
    thingItem(props, machineThing(each.name), each),
  );
}

function fileItem(props: PaletteProps, entry: BrowsedEntry, tabs: Set<string>): Item {
  const { of, file } = placeOfUri(entry.uri);
  const folder = entry.uri.slice(0, entry.uri.length - entry.name.length);
  const item: Item = {
    key: entry.uri,
    icon: Folder,
    service: S3,
    section: FILE_SECTION,
    label: entry.name,
    detail: folder,
    tail: entry.size === null ? "" : humanSize(entry.size),
    run: () => openInNewTab(browseRoute({ uri: folder, file: entry.uri })),
  };
  if (entry.archived || !isTextFile(entry.name)) {
    return { ...item, tail: entry.archived ? "archived, opens in S3" : "not text, opens in S3" };
  }
  const run = (isBeside: boolean) => {
    if (!tabs.has(entry.uri)) forgetS3Text(entry.uri);
    props.onOpen(of, file, 0, isBeside);
  };
  if (tabs.has(entry.uri)) return { ...item, tail: "", section: OPEN_SECTION, run, add: null };
  return {
    ...item,
    tail: "",
    detail: [folder, item.tail].filter(Boolean).join(" · "),
    run,
    add: () => props.onKeep(of, file),
  };
}

function folderItem({ uri, name, kind }: BrowsedEntry): Item {
  const isBucket = kind === "bucket";
  const path = uri.endsWith("/") ? uri : `${uri}/`;
  return {
    key: path,
    icon: Folder,
    ...(isBucket ? { service: S3 } : {}),
    section: isBucket ? "Buckets" : "Folders",
    label: name,
    detail: isBucket ? "" : path,
    types: path,
    run: () => undefined,
  };
}

/** The S3 files open, as addresses. */
function filesOpen({ open }: PaletteProps): Set<string> {
  const buckets = open.filter(({ of }) => thingKind(of) === "bucket");
  return new Set(buckets.flatMap(({ of, page }) => (page?.files ?? []).map(({ path }) => uriOf(of, path))));
}

function holdsWords(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/** The buckets, and the files listed in this visit, whose names hold what's typed. */
function foundInS3(props: PaletteProps, { buckets }: ThingNames, text: string, most: number): Item[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const tabs = filesOpen(props);
  const seen = seenFiles().filter(({ name, uri }) => isTextFile(name) && (tabs.has(uri) || words.length > 0));
  const files = seen.filter(({ uri }) => holdsWords(uri, words));
  const inName = files.filter(({ name }) => holdsWords(name, words));
  const inOrder = [...new Set([...inName, ...files])].slice(0, most);
  const named = rankResources(buckets.index?.resources ?? [], text, most).map(({ name }) =>
    folderItem({ ...NO_ENTRY, kind: "bucket", name, uri: `s3://${name}/` }),
  );
  return [...inOrder.map((entry) => fileItem(props, entry, tabs)), ...named];
}

const NO_ENTRY: BrowsedEntry = {
  kind: "file",
  name: "",
  key: "",
  uri: "",
  size: null,
  modified: null,
  storage_class: "",
  archived: false,
  type: "",
  types: [],
};

/** A folder of S3 read for a path being typed; null when what's typed isn't one. */
export interface S3Listing {
  entries: BrowsedEntry[];
  isReading: boolean;
  error: string;
}

function usePaused(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/**
 * The names that carry on an s3:// path (or an object's ARN or console link): a bucket's or folder's, listed once for
 * the session, then the ones starting with what follows.
 */
export function useS3Listing(typed: string): S3Listing | null {
  const path = readS3Typed(typed.startsWith("s3://") ? typed : s3Place(typed));
  const name = usePaused(path?.name ?? "");
  const folder = path ? `api/s3/folder?${new URLSearchParams({ uri: path.folder })}` : null;
  const listed = useRead<FolderPage>(folder);
  const isPartial = Boolean(listed.data?.more) && Boolean(path?.folder) && name !== "";
  const lookup = `api/s3/lookup?${new URLSearchParams({ uri: path?.folder ?? "", text: name })}`;
  const looked = useRead<LookedUp>(isPartial ? lookup : null);
  if (!path) return null;
  const every = isPartial ? (looked.data?.entries ?? []) : (listed.data?.entries ?? []);
  const starting = every.filter((entry) => entry.name.toLowerCase().startsWith(path.name.toLowerCase()));
  const holding = every.filter(
    (entry) => !starting.includes(entry) && holdsWords(entry.name, [path.name.toLowerCase()]),
  );
  return {
    entries: [...starting, ...holding].slice(0, MOST_LISTED),
    isReading: listed.reading || looked.reading,
    error: listed.error || looked.error || listed.data?.explanation || listed.data?.error || "",
  };
}

function foundInFolder(props: PaletteProps, { entries, isReading, error }: S3Listing): Found {
  const tabs = filesOpen(props);
  const folders = entries.filter(({ kind }) => kind !== "file").map(folderItem);
  const files = entries.filter(({ kind }) => kind === "file");
  const items = [...folders, ...files.map((entry) => ({ ...fileItem(props, entry, tabs), section: FILE_SECTION }))];
  if (error) return { items: [], none: <SmallTrouble class="">{error}</SmallTrouble>, help: FOLDER_KEYS };
  return { items, none: isReading ? "Listing the folder…" : "Nothing there starts with that.", help: FOLDER_KEYS };
}

/** Why a service's names aren't in the list, for the ones asked for. */
function refusals(names: ThingNames, kind: Wanted): ComponentChildren {
  const asked: [Wanted, string, Names][] = [
    [LAMBDA, "Lambda functions", names.functions],
    [STEPFUNCTIONS, "State machines", names.machines],
    [S3, "Buckets", names.buckets],
  ];
  return asked
    .filter(([key, , { error }]) => error && (kind === "all" || kind === key))
    .map(([key, label, { error }]) => <SmallTrouble key={key} class="">{`${label}: ${error}`}</SmallTrouble>);
}

function isStillReading(names: ThingNames, kind: Wanted): boolean {
  const asked: [Wanted, Names][] = [
    [LAMBDA, names.functions],
    [STEPFUNCTIONS, names.machines],
    [S3, names.buckets],
  ];
  return asked.some(([key, { index, error }]) => !index && !error && (kind === "all" || kind === key));
}

/** Everything that can be opened and matches, what's open already first. */
export function foundThings(
  props: PaletteProps,
  names: ThingNames,
  listing: S3Listing | null,
  text: string,
  kind: Wanted,
): Found {
  if (listing) return foundInFolder(props, listing);
  const most = kind === "all" ? MOST_EACH : MOST_LISTED;
  const wants = (key: Wanted) => kind === "all" || kind === key;
  const found = [
    ...(wants(LAMBDA) ? foundFunctions(props, names, text, most) : []),
    ...(wants(STEPFUNCTIONS) ? foundMachines(props, names, text, most) : []),
    ...(wants(S3) ? foundInS3(props, names, text, most) : []),
  ];
  const already = found.filter(({ add }) => add === null);
  const others = found.filter(({ add }) => add !== null);
  if (isFull(props)) {
    const none = `${MOST_FUNCTIONS} things are open. Close one to open another.`;
    return { items: already, none, help: THING_KEYS, note: already.length ? none : null };
  }
  const reading = isStillReading(names, kind);
  const note = (
    <>
      {refusals(names, kind)}
      {wants(S3) ? <p class="tw:m-0">{S3_NOTE}</p> : null}
    </>
  );
  const none = reading ? "Reading the names…" : "Nothing's name holds that.";
  return { items: [...already, ...others], none, help: THING_KEYS, note };
}

/** The line picked at first: the best match, or with nothing typed the first that isn't open yet. */
export function firstPicked(items: Item[], text: string): number {
  if (text.length > 1) return 0;
  return Math.max(
    0,
    items.findIndex(({ add }) => add !== null),
  );
}

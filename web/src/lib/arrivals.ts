/**
 * What files on their way into S3 will do, worked out from the server's plan and what the user ticked: each file's
 * fate, the tree they'll make, and what happens when they land, in sentences. Pure, so Vitest checks it.
 */

import type { ArrivalPlan, Destination, PlannedFile } from "../api/s3arrivals";
import { humanSize } from "./progress";

const GIB = 1024 ** 3;
const CENT = 0.01;

export type Kind = "upload" | "copy";
/** What to do with a file whose name is taken. */
export type Choice = "both" | "replace" | "skip";
export type RowState = "new" | "taken" | "same" | "left" | "bad";

export interface Row {
  /** Its place in the plan: two files can have one path. */
  index: number;
  path: string;
  size: number;
  state: RowState;
  /** The key it will get, '' when it isn't sent. */
  target: string;
  replaces: boolean;
  choice: Choice;
  why: string;
  file: PlannedFile;
}

/** What the user chose so far, by a file's place in the plan. */
export interface Choices {
  ticks: ReadonlyMap<number, boolean>;
  taken: ReadonlyMap<number, Choice>;
  /** Files whose bytes turned out to be the ones already there. */
  same: ReadonlySet<number>;
}

export const NO_CHOICES: Choices = { ticks: new Map(), taken: new Map(), same: new Set() };

const SYSTEM_FILE = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX\/.*|\._[^/]*|\.ipynb_checkpoints\/.*)$/i;
const SECRET_FILE =
  /(^|\/)(\.env(\.[^/]*)?|credentials|credentials\.(json|csv)|id_(rsa|dsa|ecdsa|ed25519)|\.netrc|\.pgpass|[^/]*\.(pem|p12|pfx|key))$/i;
const SECRET_FOLDER = /(^|\/)(\.aws|\.ssh|\.gnupg)\//i;

export function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

/** Why a file is left out unless it's ticked, or '' for one that goes. */
export function leftOutReason(path: string): string {
  if (SYSTEM_FILE.test(path)) return "System file, nobody needs it in S3";
  if (SECRET_FILE.test(path) || SECRET_FOLDER.test(path)) return "Often holds passwords";
  return "";
}

export function isTicked(file: PlannedFile, index: number, kind: Kind, choices: Choices): boolean {
  return choices.ticks.get(index) ?? (kind === "copy" || !leftOutReason(file.path));
}

function rowOf(file: PlannedFile, index: number, kind: Kind, choices: Choices): Row {
  const row: Row = {
    index,
    path: file.path,
    size: file.size,
    state: "new",
    target: file.key,
    replaces: false,
    choice: choices.taken.get(index) ?? "both",
    why: file.why,
    file,
  };
  if (file.state === "bad") return { ...row, state: "bad", target: "" };
  if (!isTicked(file, index, kind, choices)) {
    const why = (kind === "upload" && leftOutReason(file.path)) || "You unticked it";
    return { ...row, state: "left", target: "", why };
  }
  if (file.state === "same" || choices.same.has(index)) return { ...row, state: "same", target: "" };
  if (file.state === "new") return row;
  if (row.choice === "skip") return { ...row, state: "taken", target: "" };
  if (row.choice === "replace") return { ...row, state: "taken", replaces: true };
  return { ...row, state: "taken", target: file.free_key };
}

export function rowsOf(plan: ArrivalPlan, kind: Kind, choices: Choices): Row[] {
  return plan.files.map((file, index) => rowOf(file, index, kind, choices));
}

export function goingOf(rows: Row[]): Row[] {
  return rows.filter((row) => row.target);
}

export function bytesOf(rows: { size: number }[]): number {
  return rows.reduce((total, row) => total + row.size, 0);
}

export interface TreeFile {
  kind: "file";
  name: string;
  depth: number;
  row: Row;
}

export interface TreeFolder {
  kind: "folder";
  name: string;
  /** Its path below the destination, with its '/'. */
  path: string;
  depth: number;
  isOpen: boolean;
  exists: boolean;
  /** Every file below it that could go. */
  rows: Row[];
}

export type TreeLine = TreeFile | TreeFolder;

interface Node {
  folders: Map<string, Node>;
  files: Row[];
}

function nodeOf(rows: Row[]): Node {
  const top: Node = { folders: new Map(), files: [] };
  for (const row of rows) {
    let node = top;
    for (const part of row.path.split("/").slice(0, -1)) {
      let next = node.folders.get(part);
      if (!next) {
        next = { folders: new Map(), files: [] };
        node.folders.set(part, next);
      }
      node = next;
    }
    node.files.push(row);
  }
  return top;
}

function allBelow(node: Node): Row[] {
  return [...node.files, ...[...node.folders.values()].flatMap(allBelow)];
}

/** Folders by name, those nothing goes from (a Mac's __MACOSX/) after the rest. */
function byNameIdleLast([a, insideA]: [string, Node], [b, insideB]: [string, Node]): number {
  const isIdle = (node: Node) => Number(!allBelow(node).some((row) => row.target));
  return isIdle(insideA) - isIdle(insideB) || a.localeCompare(b);
}

function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

/** The files as the tree they'll make, a line each: files to decide on first, then folders, then the rest. */
export function treeLines(rows: Row[], shut: ReadonlySet<string>, there: ReadonlySet<string>): TreeLine[] {
  const lines: TreeLine[] = [];
  const add = (node: Node, prefix: string, depth: number) => {
    const line = (row: Row): TreeFile => ({ kind: "file", name: nameOf(row.path), depth, row });
    lines.push(...node.files.filter((row) => row.state === "taken").map(line));
    for (const [name, inside] of [...node.folders].sort(byNameIdleLast)) {
      const path = `${prefix}${name}/`;
      const isOpen = !shut.has(path);
      const below = allBelow(inside);
      lines.push({ kind: "folder", name, path, depth, isOpen, exists: there.has(path), rows: below });
      if (isOpen) add(inside, path, depth + 1);
    }
    lines.push(...node.files.filter((row) => row.state !== "taken").map(line));
  };
  add(nodeOf(rows), "", 0);
  return lines;
}

export interface Consequence {
  tone: "ok" | "warn" | "bad";
  lead: string;
  rest: string;
}

function timesWords(times: number): string {
  if (times === 1) return "once";
  return times === 2 ? "twice" : `${times.toLocaleString("en-US")} times`;
}

function triggerWords(plan: ArrivalPlan, going: Row[]): Consequence[] {
  const found: Consequence[] = [];
  for (const trigger of plan.triggers) {
    const isSetOff = (row: Row) =>
      row.target.startsWith(trigger.prefix) &&
      row.target.endsWith(trigger.suffix) &&
      (row.size > plan.parts_over ? trigger.on_parts : trigger.on_whole);
    const times = going.filter(isSetOff).length;
    if (!times) continue;
    const kind = trigger.suffix ? `every ${trigger.suffix} file` : "every new file";
    const where = trigger.prefix ? `in ${trigger.prefix}` : "in this bucket";
    if (trigger.target === "Lambda function") {
      const rest = `This bucket runs that Lambda function for ${kind} ${where}.`;
      found.push({ tone: "warn", lead: `Starts ${trigger.name} ${timesWords(times)}.`, rest });
    } else if (trigger.target !== "EventBridge") {
      const rest = `The bucket tells that ${trigger.target} about ${kind} ${where}.`;
      found.push({ tone: "warn", lead: `Sends ${count(times, "message")} to ${trigger.name}.`, rest });
    } else {
      const rest = "Whatever its rules match runs too.";
      found.push({ tone: "warn", lead: `EventBridge hears about ${count(times, "file")}.`, rest });
    }
  }
  return found;
}

function replacedWords(plan: ArrivalPlan, going: Row[]): Consequence {
  const replaced = going.filter((row) => row.replaces).length;
  if (!replaced) return { tone: "ok", lead: "Nothing is overwritten.", rest: "" };
  if (plan.versioning === "Enabled") {
    const lead = replaced === 1 ? "The replaced file can be brought back." : "The replaced files can be brought back.";
    return { tone: "ok", lead, rest: `${plan.bucket} keeps old versions.` };
  }
  if (!plan.versioning) {
    const rest = "This role can't read whether the bucket keeps old versions (s3:GetBucketVersioning).";
    return { tone: "bad", lead: `${count(replaced, "file")} may be gone for good.`, rest };
  }
  const rest = `${plan.bucket} keeps no old versions, so a replaced file can't come back.`;
  return { tone: "bad", lead: `${count(replaced, "file")} will be gone for good.`, rest };
}

function costWords(plan: ArrivalPlan, going: Row[]): Consequence {
  const bytes = bytesOf(going);
  const monthly = (bytes / GIB) * plan.storage_price;
  const lead = monthly < CENT ? "Less than $0.01 a month to keep." : `About $${monthly.toFixed(2)} a month to keep.`;
  const sending = going.length * plan.put_price;
  const once = sending < CENT ? "" : `, and $${sending.toFixed(2)} once to send`;
  return { tone: "ok", lead, rest: `${humanSize(bytes)} at Standard storage's price${once}. An estimate.` };
}

/** What will happen when the files go, worst first where it matters. */
export function consequencesOf(plan: ArrivalPlan, rows: Row[], kind: Kind): Consequence[] {
  const going = goingOf(rows);
  if (!going.length) return [];
  const found = [...triggerWords(plan, going), replacedWords(plan, going)];
  if (plan.errors.notifications) {
    const rest = "This role can't read what new files set off here (s3:GetBucketNotification).";
    found.push({ tone: "warn", lead: "It may start something.", rest });
  }
  if (kind === "copy") {
    found.push({ tone: "ok", lead: "The copy happens inside AWS.", rest: "The originals stay where they are." });
  }
  return [...found, costWords(plan, going)];
}

/** The names at the top of the destination that will come in: 'week-51/', 'notes.md'. */
export function topNames(going: Row[]): string[] {
  const named = going.map((row) => (row.path.includes("/") ? row.path : (row.target.split("/").at(-1) ?? "")));
  return [...new Set(named.map((name) => name.replace(/\/.*$/s, "/")))];
}

/** Whether a copy goes to where every file is now. */
function isWhereTheyAre(rows: Row[], bucket: string): boolean {
  return rows.length > 0 && rows.every((row) => row.file.source === `s3://${bucket}/${row.file.key}`);
}

export function headline(rows: Row[], kind: Kind, bucket = ""): string {
  const going = goingOf(rows);
  if (kind === "copy" && isWhereTheyAre(rows, bucket)) return "That's where they are now: pick another place";
  if (!going.length) return `Nothing to ${kind}: every file is already there or left out`;
  const replaced = going.filter((row) => row.replaces).length;
  const words = `${count(going.length, "file")} to ${kind}, ${humanSize(bytesOf(going))}`;
  return replaced ? `${words}, replacing ${replaced}` : words;
}

export function buttonWords(rows: Row[], kind: Kind): string {
  const going = goingOf(rows);
  const verb = kind === "upload" ? "Upload" : "Copy";
  const replaced = going.filter((row) => row.replaces).length;
  return `${verb} ${count(going.length, "file")}${replaced ? `, replace ${replaced}` : ""}`;
}

export interface DestinationWords {
  tone: "ok" | "new" | "warn" | "bad" | "none";
  lead: string;
  rest: string;
}

/** What the box says about the path in it. */
export function destinationWords(found: Destination): DestinationWords {
  if (found.state === "nowhere") return { tone: "none", lead: "Type a path, or pick a bucket.", rest: "" };
  if (found.state === "no_bucket") {
    return { tone: "bad", lead: `There's no bucket called ${found.bucket}.`, rest: "Buckets can't be made here." };
  }
  if (found.state === "unreadable") return { tone: "bad", lead: "Can't use this path.", rest: found.why };
  if (found.state === "exists") {
    const more = found.more ? "over " : "";
    const inside = `${more}${count(found.files, "file")} and ${count(found.folders, "folder")} in it now.`;
    const isEmpty = !found.files && !found.folders;
    const lead = found.prefix ? "This folder exists." : "This bucket exists.";
    return { tone: "ok", lead, rest: isEmpty ? "It's empty." : inside.replace(/^over/, "Over") };
  }
  const made = found.steps
    .filter((step) => step.exists === false)
    .map((step) => `${step.name}/`)
    .join("");
  const file = found.is_file ? " There's a file with that name too, which stays as it is." : "";
  const tone = found.meant || found.is_file ? "warn" : "new";
  return { tone, lead: "This folder doesn't exist yet.", rest: `${made} will be created.${file}` };
}

function quoted(text: string): string {
  return JSON.stringify(text);
}

/** The first of the files as boto3 would send it, for a script. */
export function pythonFor(plan: ArrivalPlan, rows: Row[], kind: Kind): string {
  const [first] = goingOf(rows);
  if (!first) return "";
  const start = 'import boto3\n\ns3 = boto3.client("s3")\n';
  if (kind === "upload") {
    return `${start}s3.upload_file(${quoted(first.path)}, ${quoted(plan.bucket)}, ${quoted(first.target)})`;
  }
  const [, bucket = "", key = ""] = /^s3:\/\/([^/]+)\/(.*)$/s.exec(first.file.source) ?? [];
  const from = `{"Bucket": ${quoted(bucket)}, "Key": ${quoted(key)}}`;
  return `${start}s3.copy(\n    ${from},\n    ${quoted(plan.bucket)},\n    ${quoted(first.target)},\n)`;
}

const RECENT_MOST = 4;

/** Recent destinations with this one first, each once. */
export function withRecent(recent: string[], uri: string): string[] {
  return [uri, ...recent.filter((each) => each !== uri)].slice(0, RECENT_MOST);
}

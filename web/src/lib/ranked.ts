/**
 * The pure side of S3's largest, newest and oldest files page: its address on the server, which commands it draws,
 * a file's type from its name, a storage class in words, each file's bar, the newest grouped by day and the oldest by
 * age, and the storage classes as shares of one bar. Vitest checks it.
 */

import type { ClassShare, RankedFile, RankingName } from "../api/s3ranked";

export const RANKING_COMMANDS: readonly RankingName[] = ["largest", "newest", "oldest"];
export const DEFAULT_COUNT = 20;

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365;
const HALF_YEAR_DAYS = 182;
const SHORTEST_BAR = 0.02;

const CLASS_WORDS: Record<string, string> = {
  STANDARD: "Standard",
  STANDARD_IA: "Standard-IA",
  ONEZONE_IA: "One Zone-IA",
  INTELLIGENT_TIERING: "Intelligent-Tiering",
  GLACIER_IR: "Glacier Instant",
  GLACIER: "Glacier Flexible",
  DEEP_ARCHIVE: "Deep Archive",
  REDUCED_REDUNDANCY: "Reduced Redundancy",
  EXPRESS_ONEZONE: "Express One Zone",
};

const CLASS_TONES: Record<string, string> = {
  STANDARD: "standard",
  STANDARD_IA: "infrequent",
  ONEZONE_IA: "infrequent",
  INTELLIGENT_TIERING: "tiering",
  GLACIER_IR: "archive",
  GLACIER: "archive",
  DEEP_ARCHIVE: "archive",
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A run of the ranked files under one heading: a day for the newest, an age for the oldest. */
export interface FileGroup {
  label: string;
  /** The place of its first file in the whole ranking, from 1. */
  first: number;
  files: RankedFile[];
  size: number;
}

/** A storage class's part of the ranked files' bytes, 0 to 1. */
export interface ClassPart {
  storageClass: string;
  words: string;
  tone: string;
  files: number;
  size: number;
  share: number;
}

/** Whether the page draws this command itself (S3's largest, newest and oldest). */
export function isRankingCommand(service: string, command: string): command is RankingName {
  return service === "s3" && (RANKING_COMMANDS as readonly string[]).includes(command);
}

/** The server's address for a ranking: '/api/s3/ranked?uri=...&ranking=largest&n=20'. */
export function rankedAddress(uri: string, ranking: RankingName, count: number): string {
  const query = new URLSearchParams({ uri, ranking, n: String(count) });
  return `/api/s3/ranked?${query}`;
}

/** The number of files the form asks for, DEFAULT_COUNT when its box is empty or isn't a whole number above 0. */
export function askedCount(text: string | undefined): number {
  const count = Number(text);
  return Number.isInteger(count) && count > 0 ? count : DEFAULT_COUNT;
}

/** 'events.json.gz' -> 'gz', 'model.tar.gz' -> 'gz', 'README' -> ''. */
export function fileType(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** 'STANDARD_IA' -> 'Standard-IA', an unknown class in plain words. */
export function classWords(storageClass: string): string {
  return CLASS_WORDS[storageClass] ?? storageClass.replaceAll("_", " ").toLowerCase();
}

/** The colour family a storage class is drawn in: standard, infrequent, tiering or archive ('other' else). */
export function classTone(storageClass: string): string {
  return CLASS_TONES[storageClass] ?? "other";
}

/** How long a file's bar is, 0 to 1, against the largest file shown; a file of any size gets a sliver. */
export function barShare(size: number, largest: number): number {
  if (largest <= 0) return SHORTEST_BAR;
  return Math.max(SHORTEST_BAR, size / largest);
}

/** The storage classes as parts of one bar, the most bytes first. */
export function classParts(classes: ClassShare[]): ClassPart[] {
  const total = classes.reduce((sum, part) => sum + part.size, 0);
  return classes.map((part) => ({
    storageClass: part.storage_class,
    words: classWords(part.storage_class),
    tone: classTone(part.storage_class),
    files: part.files,
    size: part.size,
    share: total ? part.size / total : 0,
  }));
}

function utcDay(time: number): number {
  return Math.floor(time / DAY_MS);
}

/** 'Today', 'Yesterday', or 'Mon 1 Dec' for the UTC day a time falls in. */
export function dayLabel(iso: string, now: number): string {
  const time = Date.parse(iso);
  const daysBack = utcDay(now) - utcDay(time);
  if (daysBack <= 0) return "Today";
  if (daysBack === 1) return "Yesterday";
  const date = new Date(time);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** 'Over 3 years', '2 to 3 years', '1 to 2 years', '6 to 12 months', 'Under 6 months': how old a file is. */
export function ageLabel(iso: string, now: number): string {
  const days = (now - Date.parse(iso)) / DAY_MS;
  if (days < HALF_YEAR_DAYS) return "Under 6 months";
  if (days < YEAR_DAYS) return "6 to 12 months";
  const years = Math.floor(days / YEAR_DAYS);
  if (years >= 3) return "Over 3 years";
  return `${years} to ${years + 1} years`;
}

function groupedBy(files: RankedFile[], labelOf: (file: RankedFile) => string): FileGroup[] {
  const groups: FileGroup[] = [];
  for (const [index, file] of files.entries()) {
    const label = labelOf(file);
    const last = groups.at(-1);
    if (last && last.label === label) {
      last.files.push(file);
      last.size += file.size;
    } else {
      groups.push({ label, first: index + 1, files: [file], size: file.size });
    }
  }
  return groups;
}

/** The files in their order, under a heading per day (newest) or age (oldest); one group without one for largest. */
export function fileGroups(files: RankedFile[], ranking: RankingName, now: number): FileGroup[] {
  if (ranking === "newest") return groupedBy(files, (file) => dayLabel(file.modified, now));
  if (ranking === "oldest") return groupedBy(files, (file) => ageLabel(file.modified, now));
  return groupedBy(files, () => "");
}

/** 'raw/events/' -> 'raw/events/', '' -> 'the top of the bucket'. */
export function folderWords(folder: string): string {
  return folder || "the top of the bucket";
}

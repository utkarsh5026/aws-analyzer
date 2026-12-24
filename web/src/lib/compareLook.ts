/**
 * Two folders side by side: each subfolder's bar on both sides of a middle line, the files that aren't the same
 * filtered, and folders worth comparing with. Pure, so Vitest checks it.
 */

import type { CountSize, DifferenceKind, FileDifference, FolderSides } from "../api/s3looks";
import { bucketOf } from "./bucketPages";
import { parentUri } from "./folder";

export type CompareBy = "count" | "size";

export interface SidePart {
  kind: "same" | "unsure" | "different" | "only";
  share: number;
}

export interface SideBars {
  sides: FolderSides;
  /** What's on A's side of the line and on B's, from the line outwards, each a share of the longest side. */
  a: SidePart[];
  b: SidePart[];
}

function partsOf(sides: FolderSides, only: CountSize, by: CompareBy, longest: number): SidePart[] {
  const parts: SidePart[] = [
    { kind: "same", share: sides.same[by] / longest },
    { kind: "unsure", share: sides.unsure[by] / longest },
    { kind: "different", share: sides.different[by] / longest },
    { kind: "only", share: only[by] / longest },
  ];
  return parts.filter((part) => part.share > 0);
}

/** Every subfolder's bars, the longest side of any filling its half. */
export function sideBars(folders: FolderSides[], by: CompareBy): SideBars[] {
  const shared = (sides: FolderSides) => sides.same[by] + sides.unsure[by] + sides.different[by];
  const longest = Math.max(1, ...folders.map((sides) => shared(sides) + Math.max(sides.only_a[by], sides.only_b[by])));
  return folders.map((sides) => ({
    sides,
    a: partsOf(sides, sides.only_a, by, longest),
    b: partsOf(sides, sides.only_b, by, longest),
  }));
}

export function offCount(sides: FolderSides): number {
  return sides.only_a.count + sides.only_b.count + sides.different.count + sides.unsure.count;
}

function folderOfPath(path: string): string {
  const slash = path.indexOf("/");
  return slash < 0 ? "" : path.slice(0, slash + 1);
}

/** The files of one kind ('' for any) in one subfolder (null for any) whose path holds the words typed. */
export function filesShown(
  files: FileDifference[],
  shown: { kind: DifferenceKind | ""; folder: string | null; words: string },
): FileDifference[] {
  const words = shown.words.trim().toLowerCase();
  return files.filter(
    (file) =>
      (!shown.kind || file.kind === shown.kind) &&
      (shown.folder === null || folderOfPath(file.path) === shown.folder) &&
      file.path.toLowerCase().includes(words),
  );
}

export interface Suggestion {
  uri: string;
  why: string;
}

const MOST_SUGGESTED = 8;
const COPY_WORDS = /backup|bak|copy|old|prod|staging|stage|dev|test|replica|mirror/i;

/**
 * Folders worth comparing with: the ones beside this one, those whose names say copy or stage first, and the same path in
 * the other buckets.
 */
export function suggestions(uri: string, beside: string[], buckets: string[]): Suggestion[] {
  const path = uri.slice(`s3://${bucketOf(uri)}/`.length);
  const siblings = beside
    .filter((each) => each !== uri)
    .map((each) => ({ uri: each, why: "beside it" }))
    .sort((a, b) => Number(COPY_WORDS.test(b.uri)) - Number(COPY_WORDS.test(a.uri)));
  const elsewhere = buckets
    .filter((bucket) => bucket !== bucketOf(uri))
    .map((bucket) => ({ uri: `s3://${bucket}/${path}`, why: path ? "the same path" : "another bucket" }));
  return [...siblings.slice(0, MOST_SUGGESTED - 2), ...elsewhere].slice(0, MOST_SUGGESTED);
}

/** The folder above, whose listing names the folders beside this one, '' for a bucket. */
export function besidesUri(uri: string): string {
  return parentUri(uri);
}

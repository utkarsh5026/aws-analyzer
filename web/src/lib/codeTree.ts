/**
 * What a Lambda function's Code tab works out from its package's files, none of it asking the server: the files as a
 * tree of folders (the function's own open at first, the libraries packed with it folded), the lines of it a filter
 * leaves, the language a file is highlighted as, and where a search's text falls in a line. Pure, so Vitest checks it.
 */

import type { PackageFileKind, PageFile } from "../api/code";

/** A folder or file as the tree draws it: how deep it sits, and for a folder whether it's open and what it holds. */
export interface TreeRow {
  path: string;
  name: string;
  depth: number;
  isFolder: boolean;
  isOpen: boolean;
  kind: PackageFileKind;
  size: number;
  files: number;
}

interface Folder {
  path: string;
  name: string;
  folders: Map<string, Folder>;
  files: PageFile[];
}

function newFolder(path: string, name: string): Folder {
  return { path, name, folders: new Map(), files: [] };
}

/** The files as nested folders, by the parts of their paths. */
function folderTree(files: PageFile[]): Folder {
  const root = newFolder("", "");
  for (const file of files) {
    const parts = file.path.split("/");
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      const path = folder.path ? `${folder.path}/${part}` : part;
      let next = folder.folders.get(part);
      if (!next) {
        next = newFolder(path, part);
        folder.folders.set(part, next);
      }
      folder = next;
    }
    folder.files.push(file);
  }
  return root;
}

function everyFile(folder: Folder): PageFile[] {
  const inside = [...folder.folders.values()].flatMap(everyFile);
  return [...folder.files, ...inside];
}

/** A folder's kind: 'library' when everything in it is a library's, else 'own'. */
function folderKind(files: PageFile[]): PackageFileKind {
  return files.length && files.every((file) => file.kind === "library") ? "library" : "own";
}

function parentsOf(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/** The folders open when the tab opens: every folder that holds one of the function's own files, and the handler's. */
export function openAtFirst(files: PageFile[], handlerFile: string | null): Set<string> {
  const open = new Set<string>();
  for (const file of files) {
    if (file.kind === "own" || file.path === handlerFile) {
      for (const folder of parentsOf(file.path)) open.add(folder);
    }
  }
  return open;
}

/** Whether a file's path holds the filter's text, case aside. */
function isKept(file: PageFile, filter: string): boolean {
  return file.path.toLowerCase().includes(filter);
}

function byName(one: { name: string }, other: { name: string }): number {
  return one.name.localeCompare(other.name);
}

function fileRow(file: PageFile, depth: number): TreeRow {
  const name = file.path.split("/").pop() ?? file.path;
  return { path: file.path, name, depth, isFolder: false, isOpen: false, kind: file.kind, size: file.size, files: 1 };
}

function addRows(folder: Folder, depth: number, open: Set<string>, filter: string, rows: TreeRow[]): void {
  for (const child of [...folder.folders.values()].sort(byName)) {
    const inside = everyFile(child);
    const kept = filter ? inside.filter((file) => isKept(file, filter)) : inside;
    if (!kept.length) continue;
    const isOpen = Boolean(filter) || open.has(child.path);
    const size = kept.reduce((sum, file) => sum + file.size, 0);
    rows.push({
      path: child.path,
      name: child.name,
      depth,
      isFolder: true,
      isOpen,
      kind: folderKind(inside),
      size,
      files: kept.length,
    });
    if (isOpen) addRows(child, depth + 1, open, filter, rows);
  }
  for (const file of [...folder.files].sort((one, other) => one.path.localeCompare(other.path))) {
    if (!filter || isKept(file, filter)) rows.push(fileRow(file, depth));
  }
}

/**
 * The tree's lines, folders first then files, each level by name: a folder's lines follow it while it's open. With a
 * filter, only files whose path holds it (case aside) and the folders on their way, all open.
 */
export function treeRows(files: PageFile[], open: Set<string>, filter = ""): TreeRow[] {
  const rows: TreeRow[] = [];
  addRows(folderTree(files), 0, open, filter.trim().toLowerCase(), rows);
  return rows;
}

/** A folder opened if it was shut, shut if it was open. */
export function toggled(open: Set<string>, folder: string): Set<string> {
  const next = new Set(open);
  if (next.has(folder)) next.delete(folder);
  else next.add(folder);
  return next;
}

/** The folders a file sits in, added to those open, so opening a file shows where it is. */
export function openTo(open: Set<string>, file: string): Set<string> {
  const missing = parentsOf(file).filter((folder) => !open.has(folder));
  return missing.length ? new Set([...open, ...missing]) : open;
}

const LANGUAGE_OF_EXTENSION: Record<string, string> = {
  py: "python",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
};

/** The language a file is highlighted as, from its extension; '' for one drawn as plain text. */
export function languageOf(path: string): string {
  const extension = path.includes(".") ? (path.split(".").pop() ?? "").toLowerCase() : "";
  return LANGUAGE_OF_EXTENSION[extension] ?? "";
}

/** A piece of a highlighted line: its text, the colour classes it's drawn with, and whether a search found it. */
export interface Piece {
  text: string;
  style: string;
  found?: boolean;
}

/** Where `needle` falls in `text`, case aside, as [start, end) ranges that don't overlap. */
export function foundRanges(text: string, needle: string): [number, number][] {
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const wanted = needle.toLowerCase();
  const ranges: [number, number][] = [];
  let at = haystack.indexOf(wanted);
  while (at >= 0) {
    ranges.push([at, at + wanted.length]);
    at = haystack.indexOf(wanted, at + wanted.length);
  }
  return ranges;
}

function cutPiece(piece: Piece, start: number, ranges: [number, number][]): Piece[] {
  const end = start + piece.text.length;
  const cuts = new Set<number>([0, piece.text.length]);
  for (const [from, to] of ranges) {
    if (to <= start || from >= end) continue;
    cuts.add(Math.max(from, start) - start);
    cuts.add(Math.min(to, end) - start);
  }
  const points = [...cuts].sort((one, other) => one - other);
  const out: Piece[] = [];
  for (let index = 0; index + 1 < points.length; index++) {
    const from = points[index] as number;
    const to = points[index + 1] as number;
    const middle = start + from;
    const isFound = ranges.some(([rangeFrom, rangeTo]) => middle >= rangeFrom && middle < rangeTo);
    out.push({ text: piece.text.slice(from, to), style: piece.style, found: isFound });
  }
  return out;
}

/** A line's pieces with what a search found split out and marked, the colours kept. */
export function markFound(pieces: Piece[], needle: string): Piece[] {
  const ranges = foundRanges(pieces.map((piece) => piece.text).join(""), needle);
  if (!ranges.length) return pieces;
  const out: Piece[] = [];
  let start = 0;
  for (const piece of pieces) {
    out.push(...cutPiece(piece, start, ranges));
    start += piece.text.length;
  }
  return out;
}

/** The text as plain lines, one piece each: what's drawn until the highlighter has loaded, and for other languages. */
export function plainLines(text: string): Piece[][] {
  return text.split("\n").map((line) => [{ text: line, style: "" }]);
}

/** Matches grouped by file, in the order the server found them (the handler's file first). */
export function byFile<T extends { file: string }>(matches: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const match of matches) {
    const group = groups.get(match.file) ?? [];
    group.push(match);
    groups.set(match.file, group);
  }
  return [...groups.entries()];
}

const NAME_STYLE = /\btok-(variableName|propertyName|className|typeName)\b/;

/** Whether a piece is a name worth looking up (a variable, a property or a definition), from its colour classes. */
export function isName(piece: Piece): boolean {
  return NAME_STYLE.test(piece.style);
}

/** A file's lines without the empty one a final newline leaves. */
export function withoutLastBreak(lines: Piece[][]): Piece[][] {
  const last = lines[lines.length - 1];
  const isEmpty = last?.every((piece) => !piece.text) ?? false;
  return isEmpty && lines.length > 1 ? lines.slice(0, -1) : lines;
}

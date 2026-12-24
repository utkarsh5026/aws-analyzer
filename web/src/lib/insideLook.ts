/**
 * What's inside a folder's files in words: what each state means, a kind's totals, a file's facts as rows, and the grid
 * of columns its table files have. Pure, so Vitest checks it.
 */

import type { FileState, InsideFile, KindTotal, ShapedFolder } from "../api/s3looks";
import { duration, humanSize } from "./progress";

export interface StateWords {
  label: string;
  tone: "bad" | "warn" | "" | "ok";
  means: string;
}

export const STATE_WORDS: Record<FileState, StateWords> = {
  broken: { label: "Can't be read", tone: "bad", means: "The file is damaged or cut short." },
  misnamed: {
    label: "Not what its name says",
    tone: "bad",
    means: "Its contents are another format than its extension, so tools that go by the name fail on it.",
  },
  locked: { label: "Locked", tone: "warn", means: "It needs a password before anything can read it." },
  scanned: {
    label: "Scanned, no text",
    tone: "warn",
    means:
      "Its pages are pictures: nothing in it can be searched or sent to a model until OCR (Amazon Textract) reads it.",
  },
  drifted: {
    label: "Other columns",
    tone: "warn",
    means:
      "Its columns aren't the ones most files in its folder have, so reading the folder as one table fails or fills gaps.",
  },
  ok: { label: "Reads well", tone: "ok", means: "" },
  empty: { label: "Empty", tone: "", means: "It has no bytes in it." },
  archived: {
    label: "Archived",
    tone: "",
    means: "It's in an archive class, so it needs a restore before it can be read.",
  },
  unread: { label: "Not read", tone: "", means: "The reading limit was reached before this file." },
};

export const STATE_ORDER = Object.keys(STATE_WORDS) as FileState[];

/** The states there are with how many files each has, problems first. */
export function stateCounts(files: InsideFile[]): { state: FileState; files: number }[] {
  return STATE_ORDER.map((state) => ({ state, files: files.filter((file) => file.state === state).length })).filter(
    (each) => each.files,
  );
}

const ONE_OF: Record<string, string> = {
  rows: "row",
  pages: "page",
  words: "word",
  lines: "line",
  slides: "slide",
  cells: "cell",
};

function counted(count: number, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? (ONE_OF[many] ?? many) : many}`;
}

/** 'rows: 3570' -> '3,570 rows', 'about' before one with an estimate in it. */
export function totalWords(kind: KindTotal): string {
  const [first] = Object.entries(kind.totals);
  if (!first) return humanSize(kind.size);
  const [name, count] = first;
  return `${kind.estimated.includes(name) ? "about " : ""}${counted(count, name)}`;
}

const FACT_WORDS: Record<string, string> = {
  column_count: "Columns",
  rows: "Rows",
  pages: "Pages",
  page_size: "Page size",
  width: "Width",
  height: "Height",
  words: "Words",
  codec: "Compression",
  row_groups: "Row groups",
  created_by: "Made by",
  title: "Title",
  author: "Author",
  duration: "Length",
  text: "Has text",
  sheets: "Sheets",
  slides: "Slides",
  lines: "Lines",
};

function factText(name: string, fact: unknown): string {
  if (typeof fact === "boolean") return fact ? "yes" : "no";
  if (typeof fact === "number") return name === "duration" ? duration(fact) : fact.toLocaleString("en-US");
  if (Array.isArray(fact)) return fact.every((each) => typeof each === "string") ? fact.join(", ") : `${fact.length}`;
  return typeof fact === "string" ? fact : "";
}

/** A file's facts as rows to read, the ones with a name of their own, in that order. */
export function factRows(file: InsideFile): { name: string; text: string }[] {
  return Object.entries(FACT_WORDS).flatMap(([key, name]) => {
    const text = key in file.facts ? factText(key, file.facts[key]) : "";
    return text ? [{ name, text }] : [];
  });
}

export function columnsOf(file: InsideFile): string[] {
  const { columns } = file.facts;
  return Array.isArray(columns) ? columns.map(String) : [];
}

export interface ColumnGap {
  /** Columns the usual files have that these don't, and the other way round. */
  missing: string[];
  added: string[];
}

/** How a shape differs from its folder's usual one. */
export function gapOf(folder: ShapedFolder, shape: ShapedFolder["shapes"][number]): ColumnGap {
  const usual = folder.shapes[0]?.columns ?? [];
  return {
    missing: usual.filter((name) => !shape.columns.includes(name)),
    added: shape.columns.filter((name) => !usual.includes(name)),
  };
}

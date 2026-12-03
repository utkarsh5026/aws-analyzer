/**
 * A long report laid out in parts rather than one long scroll: its answer (title, verdict, cards and the notes
 * before anything else) stays on top, each part after it is a section the reader picks from a list beside it, and
 * the next steps sit under whichever part is open. A part starts at a block that names itself (a table's or a
 * text's title, a block's label, the findings) and takes the unnamed blocks after it (notes, untitled charts).
 */

import type { Block } from "../api/types";

/** The blocks a notebook shows that the page doesn't: they say how to do in a cell what the page does itself. */
export const NOTEBOOK_ONLY = new Set(["DataGuide", "Options"]);

/** Below this many parts a report reads fine as one page. */
export const FEWEST_SECTIONS = 3;

const LONGEST_LABEL = 40;
const HEAD_KINDS = new Set(["title", "verdict", "cards"]);
const LABEL_END = /\s*[(:;,]|\s+[—–-]\s+/;
const WORD_START = /(?<=[a-z])(?=[A-Z])/g;

/** One part of a report: what the list calls it, its blocks, and whether a warning is in it (with how many). */
export interface Section {
  key: string;
  label: string;
  blocks: Block[];
  warnings: number;
}

/** A report's blocks laid out: its answer on top, its parts, and the next steps. */
export interface ReportLayout {
  head: Block[];
  sections: Section[];
  next: Block[];
}

/** Whether a block is one only a notebook needs. */
export function isNotebookOnly(block: Block): boolean {
  return block.kind === "html" && NOTEBOOK_ONLY.has(String(block.block ?? ""));
}

/**
 * A title cut to what it's about, for the list of parts: 'Errors by cause (from its log lines: ...)' -> 'Errors by
 * cause', 'Storage classes (current versions; ...)' -> 'Storage classes'.
 */
export function shortLabel(title: string): string {
  const cut = title.split(LABEL_END)[0]?.trim() || title.trim();
  return cut.length > LONGEST_LABEL ? `${cut.slice(0, LONGEST_LABEL - 1).trimEnd()}…` : cut;
}

function humanized(name: string): string {
  const words = name.replace(WORD_START, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function warningsIn(block: Block): number {
  if (block.kind !== "findings" || !Array.isArray(block.items)) return 0;
  return block.items.filter((item) => (item as { level?: string }).level === "warn").length;
}

/** What a block calls itself when it starts a part, or '' when it joins the part before it. */
export function blockName(block: Block): string {
  if (block.kind === "findings") return Array.isArray(block.items) && block.items.length ? "Findings" : "";
  if (block.kind === "table" || block.kind === "text") return shortLabel(textOf(block.title));
  if (block.kind === "tabs") return "Details";
  const label = shortLabel(textOf(block.label));
  if (label) return label;
  if (block.kind === "html") return humanized(String(block.block ?? ""));
  return "";
}

/** Blocks that come in runs and read as one part: a search's passages, a transcript's exchanges. */
const RUN_KINDS = new Set(["passage", "exchange"]);

/** A document's text and its pages' pictures, which come in turns and read as one document (a page's text too). */
const DOCUMENT_KINDS = new Set(["flow", "pages", "image"]);

function sameKind(block: Block, section: Section): boolean {
  const first = section.blocks[0];
  if (RUN_KINDS.has(block.kind)) return first?.kind === block.kind;
  if (DOCUMENT_KINDS.has(block.kind)) return DOCUMENT_KINDS.has(first?.kind ?? "");
  if (block.kind === "text" && first?.kind === "pages") return true;
  return block.kind === "html" && first?.kind === "html" && first.block === block.block;
}

function newSection(label: string, taken: Map<string, number>): Section {
  const seen = taken.get(label) ?? 0;
  taken.set(label, seen + 1);
  return { key: seen ? `${label} ${seen + 1}` : label, label, blocks: [], warnings: 0 };
}

/**
 * Lays a report's blocks out (the notebook-only ones left out): title, verdict and cards, and the notes before the
 * first part, on top; then the parts, a run of the same kind of block (a day's three charts) kept as one; then the
 * next steps.
 */
export function reportLayout(blocks: Block[]): ReportLayout {
  const layout: ReportLayout = { head: [], sections: [], next: [] };
  const taken = new Map<string, number>();
  for (const block of blocks) {
    if (isNotebookOnly(block)) continue;
    if (block.kind === "next") {
      layout.next.push(block);
      continue;
    }
    const current = layout.sections.at(-1);
    const name = blockName(block);
    const startsPart = name !== "" && !(current && sameKind(block, current));
    if (!current && (HEAD_KINDS.has(block.kind) || !startsPart)) {
      layout.head.push(block);
      continue;
    }
    const section = startsPart || !current ? newSection(name || "Details", taken) : current;
    if (section !== current) layout.sections.push(section);
    section.blocks.push(block);
    section.warnings += warningsIn(block);
  }
  return layout;
}

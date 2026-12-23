/**
 * The filter box over a list run on opening (a command page's report): the words typed, which rows of a report's
 * tables hold them all, and how many rows are left of how many, without asking the server again.
 */

import type { Block, ReportBlocks } from "../api/types";
import { cellText } from "../blocks/table";
import type { Part, TableBlock, TabsBlock } from "../blocks/types";
import { typedWords } from "./pasted";

/** The words typed, lowercase (a pasted ARN is the name in it): a row is kept when it holds every one, in any cell. */
export function filterWords(text: string): string[] {
  return typedWords(text);
}

function partText(part: Part): string {
  if ("text" in part) return part.text;
  if ("money" in part) return part.money;
  return part.call;
}

/** Everything a row shows, lowercase: its cells' text and the sentences in its prose columns. */
function rowText(table: TableBlock, row: number): string {
  const cells = (table.rows[row] ?? []).map(cellText);
  const prose = Object.values(table.prose).map((column) => (column[row] ?? []).map(partText).join(""));
  return [...cells, ...prose].join(" ").toLowerCase();
}

/** Whether a table can be narrowed: a tree's rows hang from the ones above them, so it's left whole. */
export function isFilterable(table: TableBlock): boolean {
  return !table.tree;
}

/** Whether a table's row holds every word (any row does when no word is typed). */
export function rowMatches(table: TableBlock, row: number, words: string[]): boolean {
  if (!words.length || !isFilterable(table)) return true;
  const text = rowText(table, row);
  return words.every((word) => text.includes(word));
}

function tablesIn(blocks: Block[]): TableBlock[] {
  const found: TableBlock[] = [];
  for (const block of blocks) {
    if (block.kind === "table") found.push(block as unknown as TableBlock);
    if (block.kind !== "tabs") continue;
    for (const tab of (block as unknown as TabsBlock).tabs) found.push(...tablesIn(tab.blocks));
  }
  return found;
}

/** How many rows of a report's tables the words leave, of how many there are. */
export interface RowCount {
  shown: number;
  total: number;
}

/** The rows the words leave in every table of a report's parts, and the rows there are. */
export function countRows(reports: ReportBlocks[], words: string[]): RowCount {
  let shown = 0;
  let total = 0;
  for (const report of reports) {
    for (const table of tablesIn(report.blocks).filter(isFilterable)) {
      total += table.rows.length;
      shown += table.rows.filter((_, row) => rowMatches(table, row, words)).length;
    }
  }
  return { shown, total };
}

/**
 * The pure side of the bucket policy's components (S3Policy.tsx), checked by Vitest: what a cell of the
 * who-can-do-what grid says, which rows a filter keeps, and how many principals a filter leaves.
 */

import type { AccessColumn, AccessGroup, AccessRow } from "./s3Types";

/** The grid's filters: every principal, the ones in other accounts, or the ones that can change data. */
export type AccessFilter = "all" | "other" | "changes";

const CELL_WORDS: Record<string, string> = {
  allow: "allowed",
  if: "allowed only when its conditions hold",
  deny: "denied",
  "": "not allowed",
};

/** 'Write: allowed (statement #1, Partner)', what a dot says when it's pointed at and to a screen reader. */
export function cellWords(cell: string, column: AccessColumn, sids: string[]): string {
  const words = CELL_WORDS[cell] ?? cell;
  if (!cell || sids.length === 0) return `${column.title}: ${words}`;
  return `${column.title}: ${words} (statement ${sids.join(", ")})`;
}

/** The look of a dot: allowed (in the warning colour when it changes data), conditional, denied or not allowed. */
export function cellLook(cell: string, column: AccessColumn): string {
  if (cell === "allow") return column.changes ? "change" : "allow";
  if (cell === "if" || cell === "deny") return cell;
  return "none";
}

function canChange(row: AccessRow, columns: AccessColumn[]): boolean {
  return row.cells.some((cell, index) => cell === "allow" && columns[index]?.changes);
}

function isKept(row: AccessRow, columns: AccessColumn[], filter: AccessFilter): boolean {
  if (filter === "other") return row.group === "another account";
  if (filter === "changes") return canChange(row, columns);
  return true;
}

/** The groups with only the rows a filter keeps, a group left empty dropped. */
export function filteredGroups(groups: AccessGroup[], columns: AccessColumn[], filter: AccessFilter): AccessGroup[] {
  const kept: AccessGroup[] = [];
  for (const group of groups) {
    const rows = group.rows.filter((row) => isKept(row, columns, filter));
    if (rows.length) kept.push({ ...group, rows });
  }
  return kept;
}

/** How many principals the groups hold. */
export function rowCount(groups: AccessGroup[]): number {
  return groups.reduce((total, group) => total + group.rows.length, 0);
}

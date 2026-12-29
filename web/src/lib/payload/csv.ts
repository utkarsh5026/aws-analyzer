/**
 * CSV as rows: quoted cells with commas and line breaks in them, and tabs or semicolons between cells as well as commas. A
 * text counts only when it has a header of plain, different names and every row has as many cells.
 */

import type { PlainMap } from "./types";

const DELIMITERS = [",", "\t", ";"];
const FEWEST_ROWS = 3;
const HEADER = /^[\w.#/()%$ -]+$/;

export interface CsvTable {
  delimiter: string;
  rows: PlainMap[];
}

function cellsOf(text: string, delimiter: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let isQuoted = false;
  const endCell = () => {
    rows.at(-1)?.push(cell);
    cell = "";
  };
  for (let at = 0; at < text.length; at++) {
    const character = text[at] as string;
    if (isQuoted) {
      if (character !== '"') cell += character;
      else if (text[at + 1] === '"') cell += text[++at];
      else isQuoted = false;
    } else if (character === '"' && !cell) isQuoted = true;
    else if (character === delimiter) endCell();
    else if (character === "\n") {
      endCell();
      rows.push([]);
    } else cell += character;
  }
  endCell();
  return rows;
}

function isHeader(names: string[]): boolean {
  const areNames = names.every((name) => HEADER.test(name) && name === name.trim());
  return names.length > 1 && areNames && new Set(names).size === names.length;
}

function readAs(text: string, delimiter: string): CsvTable | null {
  const [names = [], ...rows] = cellsOf(text, delimiter);
  const isTable = rows.length + 1 >= FEWEST_ROWS && isHeader(names) && rows.every((row) => row.length === names.length);
  if (!isTable) return null;
  return { delimiter, rows: rows.map((row) => Object.fromEntries(names.map((name, at) => [name, row[at] ?? ""]))) };
}

/** The table a text holds, or null. */
export function parseCsv(text: string): CsvTable | null {
  const [header = ""] = text.split("\n", 1);
  const plain = text.replaceAll("\r\n", "\n").trim();
  for (const delimiter of DELIMITERS) {
    const table = header.includes(delimiter) ? readAs(plain, delimiter) : null;
    if (table) return table;
  }
  return null;
}

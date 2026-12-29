/**
 * A file and its Lezer syntax tree, and what the two say: the name at a place, a line in colour, what a line is inside,
 * and what's known about a name from the file alone (where it's first named, how often it's used). Nothing is run and
 * nothing is asked of the server. Lines and columns are from 1, as Monaco counts them.
 */

import { Tree } from "@lezer/common";
import { highlightCode } from "@lezer/highlight";
import type { Piece } from "../lib/codeTree";
import { NAME_NODES, nameIn } from "./names";
import { type Definition, outlineOf, type PathStep, pathAt } from "./outline";
import { CODE_HIGHLIGHTERS } from "./tokens";

/** What the file says about a name: the line that defines it (else the first that names it) and how often it's named. */
export interface NameFacts {
  name: string;
  line: number;
  isDefined: boolean;
  uses: number;
}

/** A name in the file, on one line. */
export interface NamePlace {
  name: string;
  line: number;
  column: number;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

export class ParsedFile {
  readonly starts: number[];
  private items: Definition[] | null = null;

  constructor(
    readonly text: string,
    readonly tree: Tree = Tree.empty,
    starts?: number[],
  ) {
    this.starts = starts ?? lineStarts(text);
  }

  /** The same file with more of it parsed. */
  withTree(tree: Tree): ParsedFile {
    return new ParsedFile(this.text, tree, this.starts);
  }

  get lines(): number {
    return this.starts.length;
  }

  clamp(line: number): number {
    return Math.min(Math.max(1, line), this.lines);
  }

  private startOf(line: number): number {
    return this.starts[line - 1] ?? this.text.length;
  }

  lineText(line: number): string {
    return this.text.slice(this.startOf(line), this.endOf(line));
  }

  /** Where a line's text ends, before its line break. */
  private endOf(line: number): number {
    if (line >= this.lines) return this.text.length;
    const end = this.startOf(line + 1) - 1;
    return this.text[end - 1] === "\r" ? end - 1 : end;
  }

  /** The line and column of a place in the text. */
  placeOf(position: number): { line: number; column: number } {
    const line = this.lineOf(position);
    return { line, column: position - this.startOf(line) + 1 };
  }

  private lineOf(position: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((this.starts[middle] ?? 0) <= position) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  }

  lineInColour(line: number): Piece[] {
    const pieces: Piece[] = [];
    const put = (text: string, style: string) => pieces.push({ text, style });
    highlightCode(this.text, this.tree, CODE_HIGHLIGHTERS, put, () => undefined, this.startOf(line), this.endOf(line));
    return pieces;
  }

  outline(): Definition[] {
    this.items ??= outlineOf(this.tree, this.text);
    return this.items;
  }

  /** What a line is inside: its function, loops and conditions, outermost first. */
  path(line: number): PathStep[] {
    const at = this.clamp(line);
    const text = this.lineText(at);
    return pathAt(this.tree, this.text, this.startOf(at) + text.length - text.trimStart().length);
  }

  nameAt(line: number, column: number): NamePlace | null {
    const found = nameIn(this.tree, this.text, Math.min(this.startOf(line) + column - 1, this.endOf(line)));
    if (!found) return null;
    return { name: found.name, line, column: found.from - this.startOf(line) + 1 };
  }

  /** A name's facts, null for an attribute or a key the file doesn't define: its first use says nothing. */
  factsOf({ name, line, column }: NamePlace): NameFacts | null {
    const defined = this.outline().find((item) => item.name === name);
    const node = this.tree.resolveInner(this.startOf(line) + column - 1, 1);
    if (node.name.startsWith("Property") && !defined) return null;
    let uses = 0;
    let first = 0;
    this.tree.iterate({
      enter: ({ name: kind, from, to }) => {
        if (!NAME_NODES.has(kind) || this.text.slice(from, to) !== name) return;
        uses += 1;
        first ||= this.lineOf(from);
      },
    });
    return { name, line: defined?.line ?? first, isDefined: Boolean(defined), uses };
  }
}

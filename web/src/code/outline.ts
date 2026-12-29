/**
 * A file's outline for the editor's side panel: the functions, classes and methods it defines, each with its line and
 * how deep it sits, read from the Lezer syntax tree the highlighter already builds (nothing is run). Python's
 * FunctionDefinition and ClassDefinition, JavaScript and TypeScript's function, class and method declarations. Also
 * where a line sits in the file (pathAt): the definitions, loops and conditions it's inside, outermost first.
 */

import type { SyntaxNode, Tree } from "@lezer/common";

/** What a definition is, as the outline marks it: "state" is a state machine's, which its definition's page names rather than the syntax tree. */
export type OutlineKind = "function" | "class" | "method" | "state";

/** A definition in a file: its name, what it is, its line (from 1) and how many definitions hold it. */
export interface OutlineItem {
  name: string;
  kind: OutlineKind;
  line: number;
  depth: number;
}

/** One read from the file itself, which says where it ends too. */
export interface Definition extends OutlineItem {
  last: number;
}

const KIND_OF_NODE: Record<string, OutlineKind> = {
  FunctionDefinition: "function",
  ClassDefinition: "class",
  FunctionDeclaration: "function",
  ClassDeclaration: "class",
  MethodDeclaration: "method",
};

const NAME_NODES = new Set(["VariableName", "VariableDefinition", "PropertyDefinition", "PrivatePropertyDefinition"]);

function lineAt(text: string, position: number): number {
  let line = 1;
  for (let at = text.indexOf("\n"); at >= 0 && at < position; at = text.indexOf("\n", at + 1)) line += 1;
  return line;
}

/** Where a definition's code ends: Python's nodes run on over the blank lines after it. */
function endOf(text: string, from: number, to: number): number {
  return from + text.slice(from, to).trimEnd().length;
}

function nameOf(node: SyntaxNode, text: string): string {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (NAME_NODES.has(child.name)) return text.slice(child.from, child.to);
  }
  return "";
}

function kindIn(kind: OutlineKind, depth: number, holder: OutlineKind | undefined): OutlineKind {
  const isMethod = kind === "function" && depth > 0 && holder === "class";
  return isMethod ? "method" : kind;
}

/** The definitions in `text`, parsed into `tree`, in the order they appear. */
export function outlineOf(tree: Tree, text: string): Definition[] {
  const items: Definition[] = [];
  const holders: OutlineKind[] = [];
  tree.iterate({
    enter: (node) => {
      const kind = KIND_OF_NODE[node.name];
      if (!kind) return;
      const name = nameOf(node.node, text);
      const depth = holders.length;
      const shown = kindIn(kind, depth, holders[depth - 1]);
      if (name)
        items.push({
          name,
          kind: shown,
          line: lineAt(text, node.from),
          last: lineAt(text, endOf(text, node.from, node.to)),
          depth,
        });
      holders.push(shown === "method" ? "function" : shown);
    },
    leave: (node) => {
      if (KIND_OF_NODE[node.name]) holders.pop();
    },
  });
  return items;
}

/** Something a line is inside: a definition's name, or a loop's or condition's own words, and its line. */
export interface PathStep {
  label: string;
  line: number;
  isDefinition: boolean;
}

const BLOCK_NODES = new Set(["ForStatement", "WhileStatement", "WithStatement", "IfStatement", "TryStatement"]);
const LONGEST_STEP = 34;
const HEADER_END = /\s*[:{(]?\s*$/;

/** A block's first line as a step of the path: 'for row in rows:' -> 'for row in rows'. */
function headerOf(text: string, from: number): string {
  const end = text.indexOf("\n", from);
  const header = text.slice(from, end < 0 ? undefined : end).replace(HEADER_END, "");
  return header.length > LONGEST_STEP ? `${header.slice(0, LONGEST_STEP - 1)}…` : header;
}

/** What the code at `position` is inside, outermost first. */
export function pathAt(tree: Tree, text: string, position: number): PathStep[] {
  const steps: PathStep[] = [];
  for (let node: SyntaxNode | null = tree.resolveInner(position, 1); node; node = node.parent) {
    const isDefinition = node.name in KIND_OF_NODE;
    if (!isDefinition && !BLOCK_NODES.has(node.name)) continue;
    const label = isDefinition ? nameOf(node, text) : headerOf(text, node.from);
    if (label) steps.unshift({ label, line: lineAt(text, node.from), isDefinition });
  }
  return steps;
}

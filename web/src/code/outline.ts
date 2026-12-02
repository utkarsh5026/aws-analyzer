/**
 * A file's outline for the editor's side panel: the functions, classes and methods it defines, each with its line and
 * how deep it sits, read from the Lezer syntax tree the highlighter already builds (nothing is run). Python's
 * FunctionDefinition and ClassDefinition, JavaScript and TypeScript's function, class and method declarations.
 */

import type { SyntaxNode, Tree } from "@lezer/common";

/** What a definition is, as the outline marks it. */
export type OutlineKind = "function" | "class" | "method";

/** A definition in a file: its name, what it is, its line (from 1) and how many definitions hold it. */
export interface OutlineItem {
  name: string;
  kind: OutlineKind;
  line: number;
  depth: number;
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
export function outlineOf(tree: Tree, text: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const holders: OutlineKind[] = [];
  tree.iterate({
    enter: (node) => {
      const kind = KIND_OF_NODE[node.name];
      if (!kind) return;
      const name = nameOf(node.node, text);
      const depth = holders.length;
      const shown = kindIn(kind, depth, holders[depth - 1]);
      if (name) items.push({ name, kind: shown, line: lineAt(text, node.from), depth });
      holders.push(shown === "method" ? "function" : shown);
    },
    leave: (node) => {
      if (KIND_OF_NODE[node.name]) holders.pop();
    },
  });
  return items;
}

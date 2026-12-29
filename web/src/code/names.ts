/**
 * Where a name is in a file's Lezer syntax tree: a variable, a property or a type, as each language's parser calls them.
 */

import type { Tree } from "@lezer/common";

export const NAME_NODES = new Set([
  "VariableName",
  "PropertyName",
  "VariableDefinition",
  "PropertyDefinition",
  "TypeName",
  "TypeDefinition",
]);

/** The name at `position` of `text`, and where it starts; null when there isn't one. */
export function nameIn(tree: Tree, text: string, position: number): { name: string; from: number } | null {
  for (const side of [1, -1] as const) {
    const node = tree.resolveInner(position, side);
    if (NAME_NODES.has(node.name)) return { name: text.slice(node.from, node.to), from: node.from };
  }
  return null;
}

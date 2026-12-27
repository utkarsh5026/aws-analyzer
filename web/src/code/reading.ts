/**
 * What the editor's extensions read from a file that's open: the name at a place, the whole syntax tree, a line in
 * colour, and what's known about a name from the file alone (where it's first named, how often it's used). Pure reads of
 * CodeMirror's state: nothing is run and nothing is asked of the server.
 */

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import { highlightCode } from "@lezer/highlight";
import type { Piece } from "../lib/codeTree";
import { type OutlineItem, outlineOf } from "./outline";
import { CODE_HIGHLIGHTERS } from "./tokens";

const NAME_NODES = new Set([
  "VariableName",
  "PropertyName",
  "VariableDefinition",
  "PropertyDefinition",
  "TypeName",
  "TypeDefinition",
]);
const PARSE_MS = 300;

const texts = new WeakMap<Text, string>();

/** The file's text, kept for as long as its document is, since scrolling asks for it again and again. */
export function textOf(state: EditorState): string {
  let text = texts.get(state.doc);
  if (text === undefined) {
    text = state.doc.toString();
    texts.set(state.doc, text);
  }
  return text;
}

/** The syntax tree of the whole file, or as much of it as was read in PARSE_MS. */
export function wholeTree(state: EditorState) {
  return ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? syntaxTree(state);
}

export function outlineIn(state: EditorState): OutlineItem[] {
  return outlineOf(wholeTree(state), textOf(state));
}

/** The name the cursor or a click is on, and where it starts and ends; null when it isn't on one. */
export function nameAt(state: EditorState, position: number): { name: string; from: number; to: number } | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    const node = tree.resolveInner(position, side);
    if (NAME_NODES.has(node.name)) return { name: state.sliceDoc(node.from, node.to), from: node.from, to: node.to };
  }
  return null;
}

/** A line of the file as pieces in colour, without its indentation when `isTrimmed`. */
export function lineInColour(state: EditorState, number: number, isTrimmed = false): Piece[] {
  const line = state.doc.line(number);
  const from = isTrimmed ? line.to - line.text.trimStart().length : line.from;
  const pieces: Piece[] = [];
  const put = (text: string, style: string) => pieces.push({ text, style });
  highlightCode(textOf(state), syntaxTree(state), CODE_HIGHLIGHTERS, put, () => undefined, from, line.to);
  return pieces;
}

/** Pieces of code as elements, their text as text. */
export function piecesDom(pieces: Piece[]): HTMLElement {
  const code = document.createElement("code");
  for (const piece of pieces) {
    const span = document.createElement("span");
    if (piece.style) span.className = piece.style;
    span.textContent = piece.text;
    code.append(span);
  }
  return code;
}

/** What the file says about a name: the line that defines it (else the first that names it) and how often it's named. */
export interface NameFacts {
  name: string;
  line: number;
  isDefined: boolean;
  uses: number;
}

/** A name's facts, null for a name that's an attribute or a key the file doesn't define: its first use says nothing. */
export function factsOf(state: EditorState, position: number): NameFacts | null {
  const found = nameAt(state, position);
  if (!found) return null;
  const { name } = found;
  const defined = outlineIn(state).find((item) => item.name === name);
  const isAttribute = syntaxTree(state).resolveInner(found.from, 1).name.startsWith("Property");
  if (isAttribute && !defined) return null;
  let uses = 0;
  let first = 0;
  wholeTree(state).iterate({
    enter: (node) => {
      if (!NAME_NODES.has(node.name) || state.sliceDoc(node.from, node.to) !== name) return;
      uses += 1;
      first ||= state.doc.lineAt(node.from).number;
    },
  });
  return { name, line: defined?.line ?? first, isDefined: Boolean(defined), uses };
}

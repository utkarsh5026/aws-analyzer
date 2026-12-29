/**
 * What the read-only viewer reads from a file that's open: the name at a place, the whole syntax tree, and code in
 * colour as elements. Pure reads of CodeMirror's state: nothing is run and nothing is asked of the server.
 */

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import { nameIn } from "./names";
import { type OutlineItem, outlineOf } from "./outline";

const PARSE_MS = 300;

const texts = new WeakMap<Text, string>();

/** The file's text, kept for as long as its document is, since it's asked for again and again. */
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

/** The name the cursor or a click is on; '' when it isn't on one. */
export function nameAt(state: EditorState, position: number): string {
  return nameIn(syntaxTree(state), textOf(state), position)?.name ?? "";
}

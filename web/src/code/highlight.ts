/**
 * Source code in colour for the Code tab, by Lezer's parsers (the ones CodeMirror uses): Python, JavaScript and
 * TypeScript (with JSX), JSON and YAML, each line a list of pieces with Lezer's `tok-*` classes, which the stylesheet
 * colours for a light and a dark page. Nothing is drawn as HTML, so a file's text can't become markup. This module is
 * loaded with import() when the tab first shows a file, and each language's parser only when a file in it is shown,
 * so a Python function never loads JavaScript's.
 */

import type { Parser } from "@lezer/common";
import { highlightCode } from "@lezer/highlight";
import type { Piece } from "../lib/codeTree";
import { CODE_HIGHLIGHTERS } from "./tokens";

const PARSERS: Record<string, () => Promise<Parser>> = {
  python: () => import("@lezer/python").then((loaded) => loaded.parser),
  javascript: () => import("@lezer/javascript").then((loaded) => loaded.parser),
  jsx: () => import("@lezer/javascript").then((loaded) => loaded.parser.configure({ dialect: "jsx" })),
  typescript: () => import("@lezer/javascript").then((loaded) => loaded.parser.configure({ dialect: "ts" })),
  tsx: () => import("@lezer/javascript").then((loaded) => loaded.parser.configure({ dialect: "ts jsx" })),
  json: () => import("@lezer/json").then((loaded) => loaded.parser),
  yaml: () => import("@lezer/yaml").then((loaded) => loaded.parser),
};

const loaded = new Map<string, Promise<Parser>>();

/** A language's parser, loaded once; null for a language drawn as plain text. */
export function loadParser(language: string): Promise<Parser | null> {
  const load = PARSERS[language];
  if (!load) return Promise.resolve(null);
  let parser = loaded.get(language);
  if (!parser) {
    parser = load();
    loaded.set(language, parser);
  }
  return parser;
}

/** The text as lines of coloured pieces; without a parser, plain lines. */
export function highlightLines(text: string, parser: Parser | null): Piece[][] {
  if (!parser) return text.split("\n").map((line) => [{ text: line, style: "" }]);
  const lines: Piece[][] = [[]];
  highlightCode(
    text,
    parser.parse(text),
    CODE_HIGHLIGHTERS,
    (piece, style) => {
      (lines[lines.length - 1] as Piece[]).push({ text: piece, style });
    },
    () => {
      lines.push([]);
    },
  );
  return lines;
}

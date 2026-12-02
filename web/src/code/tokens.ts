/**
 * The classes code is coloured by, in the Code tab's editor and its search results: Lezer's `tok-*` classes
 * (`classHighlighter`), plus `tok-function` for a function's name where it's called or defined, which
 * `classHighlighter` reads as a plain variable or property. The stylesheet gives each class the colour scheme's own
 * code colour (`--code-*`), for a light and a dark page.
 */

import { classHighlighter, type Highlighter, tagHighlighter, tags } from "@lezer/highlight";

const functionHighlighter = tagHighlighter([
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: "tok-function" },
]);

/** Every highlighter the page colours code with, for `highlightCode` and CodeMirror's `syntaxHighlighting`. */
export const CODE_HIGHLIGHTERS: readonly Highlighter[] = [classHighlighter, functionHighlighter];

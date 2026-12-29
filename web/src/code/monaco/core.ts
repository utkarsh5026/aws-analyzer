/**
 * Monaco with only what a read-only editor uses: find, going to a line, folding, a function's header kept in view, details on hover,
 * the name under the cursor lit wherever it is, matching brackets and copying. None of its languages: a file's colours
 * and outline come from Lezer (code/parsed.ts), as everywhere else on the page. It's a chunk of its own
 * (vite.config.ts), so a change to the page doesn't send it again.
 */

import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/features/bracketMatching/register.js";
import "monaco-editor/features/clipboard/register.js";
import "monaco-editor/features/find/register.js";
import "monaco-editor/features/folding/register.js";
import "monaco-editor/features/gotoLine/register.js";
import "monaco-editor/features/hover/register.js";
import "monaco-editor/features/stickyScroll/register.js";
import "monaco-editor/features/wordHighlighter/register.js";
import "monaco-editor/features/wordOperations/register.js";

/** Esc is the page's, which closes the chat, then the editor: Monaco would take it to drop the selection. */
monaco.editor.addKeybindingRule({ keybinding: monaco.KeyCode.Escape, command: "-cancelSelection" });

export { monaco };
export type CodeEditor = monaco.editor.IStandaloneCodeEditor;

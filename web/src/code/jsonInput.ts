/**
 * An editor for JSON that's sent somewhere (a Lambda event, an execution's input), on CodeMirror 6: Lezer's colours
 * (the `tok-*` classes the rest of the page draws code with), matching brackets, indenting and undo. Text put in from
 * outside (a sample picked, a file read) is undone in a step of its own, and isn't told back as typing. Tab moves on to the
 * next control, as in any form. Loaded with import() when an editor is first shown.
 */

import { defaultKeymap, history, historyKeymap, isolateHistory } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { Annotation, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { CODE_HIGHLIGHTERS } from "./tokens";

export interface JsonInputHandlers {
  onChange: (text: string) => void;
  onSubmit: () => void;
}

export interface JsonInput {
  setText: (text: string) => void;
  focus: () => void;
  destroy: () => void;
}

const fromOutside = Annotation.define<boolean>();

const INPUT_THEME = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--ink)", fontSize: ".82rem", height: "100%" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.55" },
  ".cm-content": { padding: "10px 0", caretColor: "var(--accent)" },
  ".cm-line": { padding: "0 12px" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "var(--code-found)",
  },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--accent-soft)", outline: "1px solid var(--accent)" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "var(--bad-soft)" },
});

/** A JSON editor in `parent` holding `text`, telling `handlers` what's typed and when Ctrl or Cmd Enter is pressed. */
export function createJsonInput(
  parent: HTMLElement,
  text: string,
  label: string,
  handlers: JsonInputHandlers,
): JsonInput {
  const submit = () => {
    handlers.onSubmit();
    return true;
  };
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        EditorView.editorAttributes.of({ class: "aa-cm" }),
        EditorView.contentAttributes.of({ "aria-label": label }),
        json(),
        history(),
        bracketMatching(),
        indentOnInput(),
        drawSelection(),
        EditorView.lineWrapping,
        keymap.of([{ key: "Mod-Enter", run: submit }, ...historyKeymap, ...defaultKeymap]),
        ...CODE_HIGHLIGHTERS.map((highlighter) => syntaxHighlighting(highlighter)),
        EditorView.updateListener.of((update) => {
          const isTyped = !update.transactions.some((transaction) => transaction.annotation(fromOutside));
          if (update.docChanged && isTyped) handlers.onChange(update.state.doc.toString());
        }),
        INPUT_THEME,
      ],
    }),
  });
  return {
    setText: (next) => {
      if (next === view.state.doc.toString()) return;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
        annotations: [fromOutside.of(true), isolateHistory.of("full")],
      });
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}

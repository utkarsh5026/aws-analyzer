/**
 * What the agent draws over a file. The full-window editor draws all of it (code/monaco/): the lines picked, the ones
 * an answer points at, the ones that failed (a pill at the line's end, a red dot in the gutter), a suggested change drawn
 * in the code (never applied), and places for the page's own parts: a card or a bar under a line, and a small toolbar
 * under the selection. Each such place is an element the page makes and draws into, so an editor only has to put it
 * where it goes. The Code tab's CodeMirror viewer draws the lines picked and the toolbar (`selectionAsk`).
 */

import { type EditorState, type Extension, StateEffect, StateField, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, showTooltip, type Tooltip } from "@codemirror/view";
import type { LineRange } from "../lib/codeAsk";
import type { Piece } from "../lib/codeTree";

/** An element of the page's and the line it goes under. */
export interface Placed {
  line: number;
  host: HTMLElement;
}

/** Words at the end of a line, which a click answers. */
export interface LinePill {
  line: number;
  text: string;
  kind: "failing" | "answered" | "opens";
}

/** Lines a suggested change puts in, in colour, under a line of the file. */
export interface NewLines {
  after: number;
  lines: Piece[][];
}

/** What's drawn over the file for the agent. */
export interface AssistLook {
  picked: LineRange | null;
  cited: LineRange | null;
  pills: LinePill[];
  removed: number[];
  added: NewLines[];
  under: Placed[];
  bar: Placed | null;
}

export const NO_ASSIST: AssistLook = {
  picked: null,
  cited: null,
  pills: [],
  removed: [],
  added: [],
  under: [],
  bar: null,
};

/** What the reader does: selects lines (null once nothing is), or clicks a pill. */
export interface AssistHandlers {
  /** Whether it's the full-window editor, which is Monaco; else it's CodeMirror. */
  isEditor: boolean;
  onSelect: (lines: LineRange | null) => void;
  onPill: (pill: LinePill) => void;
}

const setAssist = StateEffect.define<AssistLook>();

const assisted = StateField.define<AssistLook | null>({
  create: () => null,
  update: (look, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setAssist)) return effect.value;
    return look;
  },
});

const pickedLines = EditorView.decorations.compute([assisted, "doc"], (state) => {
  const picked = state.field(assisted)?.picked;
  if (!picked) return Decoration.none;
  const last = Math.min(picked.last, state.doc.lines);
  const numbers = Array.from({ length: Math.max(0, last - picked.first + 1) }, (_, index) => picked.first + index);
  return Decoration.set(
    numbers.map((line) => Decoration.line({ class: "aa-cm-picked" }).range(state.doc.line(line).from)),
  );
});

function isRedrawn(transaction: Transaction): boolean {
  return transaction.docChanged || transaction.effects.some((effect) => effect.is(setAssist));
}

/** The toolbar under the selection; `create` stays the same for a host, so moving it doesn't make it again. */
const toolbar = StateField.define<{ host: HTMLElement; tooltip: Tooltip } | null>({
  create: () => null,
  update: (shown, transaction) => {
    if (!isRedrawn(transaction)) return shown;
    const bar = transaction.state.field(assisted)?.bar;
    if (!bar || bar.line > transaction.state.doc.lines) return null;
    const { host } = bar;
    const create = shown?.host === host ? shown.tooltip.create : () => ({ dom: host, offset: { x: 0, y: 6 } });
    return { host, tooltip: { pos: transaction.state.doc.line(bar.line).from, above: false, create } };
  },
  provide: (field) => showTooltip.from(field, (shown) => shown?.tooltip ?? null),
});

/** The lines the main selection covers, null when it's only a cursor; a line it ends before isn't one. */
function selectedLines(state: EditorState): LineRange | null {
  const { from, to, empty } = state.selection.main;
  if (empty) return null;
  const first = state.doc.lineAt(from).number;
  const end = state.doc.lineAt(to);
  const last = to === end.from && end.number > first ? end.number - 1 : end.number;
  return { first, last };
}

/** Whether the reader is in the find box, whose matches are selected one after another without being picked. */
function isFinding(view: EditorView): boolean {
  return Boolean(view.root.activeElement?.closest(".cm-panels"));
}

/** Tells of a selection once it's made: while the mouse is down it's still changing. */
function tellsSelection(handlers: AssistHandlers): Extension {
  let isHeld = false;
  let told = "";
  const tell = (view: EditorView) => {
    const lines = isFinding(view) ? null : selectedLines(view.state);
    const now = JSON.stringify(lines);
    if (now === told) return;
    told = now;
    handlers.onSelect(lines);
  };
  return [
    EditorView.domEventObservers({
      mousedown: (_, view) => {
        isHeld = true;
        const letGo = () => {
          isHeld = false;
          setTimeout(() => tell(view));
        };
        window.addEventListener("mouseup", letGo, { once: true });
      },
    }),
    EditorView.updateListener.of((update) => {
      if ((update.selectionSet || update.docChanged) && !isHeld) tell(update.view);
    }),
  ];
}

const ASSIST_THEME = EditorView.theme({
  ".aa-cm-picked, .aa-cm-picked.cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--accent) 13%, var(--surface))",
  },
  ".cm-tooltip": { border: "0", backgroundColor: "transparent", zIndex: "210" },
});

/** The lines selected and the toolbar under them, telling `handlers` what's selected. */
export function selectionAsk(handlers: AssistHandlers): Extension {
  return [assisted, pickedLines, toolbar, tellsSelection(handlers), ASSIST_THEME];
}

/** Draws `look`'s picked lines and toolbar over the file. */
export function showAssist(view: EditorView, look: AssistLook): void {
  view.dispatch({ effects: setAssist.of(look) });
}

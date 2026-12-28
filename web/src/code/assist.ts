/**
 * What the full-window editor adds to the read-only viewer so the agent can be asked about code where it is: the lines
 * picked, the ones an answer points at, the ones that failed (a pill at the line's end, a red dot in the gutter), a
 * suggested change drawn in the code (never applied), and places for the page's own parts: a card or a bar under a
 * line, and a small toolbar under the selection. Each such place is an element the page makes and draws into, so
 * CodeMirror only has to put it where it goes. All words go in as text.
 */

import { type EditorState, type Extension, StateEffect, StateField, type Transaction } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { indentStep, type LineRange } from "../lib/codeAsk";
import type { Piece } from "../lib/codeTree";
import { piecesDom, textOf } from "./reading";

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

/** What the reader does: selects lines (null once nothing is), or clicks a pill. */
export interface AssistHandlers {
  /** Whether it's the full-window editor, which has the minimap, kept headers, details on hover and indent guides too. */
  isEditor: boolean;
  onSelect: (lines: LineRange | null) => void;
  onPill: (pill: LinePill) => void;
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

const setAssist = StateEffect.define<AssistLook>();

const assisted = StateField.define<AssistLook>({
  create: () => NO_ASSIST,
  update: (look, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setAssist)) return effect.value;
    return look;
  },
});

/** The lines that failed, as the gutter and the minimap mark them; none in a viewer without the assistant. */
export function failingIn(state: EditorState): Map<number, string> {
  const pills = state.field(assisted, false)?.pills ?? [];
  return new Map(pills.filter((pill) => pill.kind === "failing").map((pill) => [pill.line, pill.text]));
}

/** The lines picked, for the minimap. */
export function pickedIn(state: EditorState): LineRange | null {
  return state.field(assisted, false)?.picked ?? null;
}

class HostWidget extends WidgetType {
  constructor(readonly host: HTMLElement) {
    super();
  }

  override eq(other: HostWidget): boolean {
    return other.host === this.host;
  }

  override toDOM(): HTMLElement {
    return this.host;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const PILL_TITLES: Record<LinePill["kind"], string> = {
  failing: "Ask the agent why this line fails",
  answered: "Show the answer again",
  opens: "Open its code beside (Ctrl and a click on the line does too)",
};

class PillWidget extends WidgetType {
  constructor(
    readonly pill: LinePill,
    readonly handlers: AssistHandlers,
  ) {
    super();
  }

  override eq(other: PillWidget): boolean {
    return JSON.stringify(other.pill) === JSON.stringify(this.pill);
  }

  override toDOM(): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `aa-cm-pill aa-cm-pill-${this.pill.kind}`;
    button.textContent = this.pill.text;
    button.title = PILL_TITLES[this.pill.kind];
    button.addEventListener("click", () => this.handlers.onPill(this.pill));
    return button;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class NewLinesWidget extends WidgetType {
  constructor(readonly added: NewLines) {
    super();
  }

  override eq(other: NewLinesWidget): boolean {
    return JSON.stringify(other.added) === JSON.stringify(this.added);
  }

  override toDOM(): HTMLElement {
    const box = document.createElement("div");
    box.className = "aa-cm-added";
    box.setAttribute("aria-label", "Suggested lines, not in the file");
    for (const pieces of this.added.lines) {
      const line = document.createElement("div");
      const plus = document.createElement("i");
      plus.textContent = "+";
      line.append(plus, piecesDom(pieces));
      box.append(line);
    }
    return box;
  }
}

/** Where a block goes to sit under a line: after its end, in the order the blocks are given. */
function under(state: EditorState, line: number, widget: WidgetType, order: number) {
  const at = line < 1 ? 0 : state.doc.line(Math.min(line, state.doc.lines)).to;
  return Decoration.widget({ widget, block: true, side: line < 1 ? -1 : 1 + order }).range(at);
}

function linesOf(state: EditorState, range: LineRange | null): number[] {
  if (!range) return [];
  const last = Math.min(range.last, state.doc.lines);
  return Array.from({ length: Math.max(0, last - range.first + 1) }, (_, index) => range.first + index);
}

function decorate(state: EditorState, look: AssistLook, handlers: AssistHandlers): DecorationSet {
  const marked = (numbers: number[], name: string) =>
    numbers
      .filter((number) => number >= 1 && number <= state.doc.lines)
      .map((number) => Decoration.line({ class: name }).range(state.doc.line(number).from));
  const pills = look.pills
    .filter((pill) => pill.line <= state.doc.lines)
    .map((pill) =>
      Decoration.widget({ widget: new PillWidget(pill, handlers), side: 1 }).range(state.doc.line(pill.line).to),
    );
  return Decoration.set(
    [
      ...marked(linesOf(state, look.picked), "aa-cm-picked"),
      ...marked(linesOf(state, look.cited), "aa-cm-cited"),
      ...marked(look.removed, "aa-cm-removed"),
      ...pills,
      ...look.added.map((added) => under(state, added.after, new NewLinesWidget(added), 0)),
      ...look.under.map((placed, order) => under(state, placed.line, new HostWidget(placed.host), order + 1)),
    ],
    true,
  );
}

function isRedrawn(transaction: Transaction): boolean {
  return transaction.docChanged || transaction.effects.some((effect) => effect.is(setAssist));
}

function layer(handlers: AssistHandlers): Extension {
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update: (shown, transaction) =>
      isRedrawn(transaction) ? decorate(transaction.state, transaction.state.field(assisted), handlers) : shown,
    provide: (field) => EditorView.decorations.from(field),
  });
}

/** The toolbar under the selection; `create` stays the same for a host, so moving it doesn't make it again. */
const toolbar = StateField.define<{ host: HTMLElement; tooltip: Tooltip } | null>({
  create: () => null,
  update: (shown, transaction) => {
    if (!isRedrawn(transaction)) return shown;
    const bar = transaction.state.field(assisted).bar;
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
      mousedown: (event, view) => {
        if ((event.target as HTMLElement).closest?.(".aa-cm-host-part, .aa-cm-note-part, .aa-cm-pill")) return;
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

/** Keeps the page's parts as wide as the code that's in view, and CodeMirror's measures right as they grow. */
const fitsHosts = ViewPlugin.fromClass(
  class {
    readonly sizes: ResizeObserver;
    readonly watched = new Set<HTMLElement>();

    constructor(readonly view: EditorView) {
      this.sizes = new ResizeObserver(() => this.measure());
      this.sizes.observe(view.scrollDOM);
      this.measure();
    }

    update(update: ViewUpdate) {
      for (const { host } of update.state.field(assisted).under) {
        if (this.watched.has(host)) continue;
        this.watched.add(host);
        this.sizes.observe(host);
      }
      if (update.geometryChanged) this.measure();
    }

    measure() {
      this.view.requestMeasure({
        key: "aa-hosts",
        read: (view) => {
          const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters")?.offsetWidth ?? 0;
          return { gutters, room: view.scrollDOM.clientWidth - gutters };
        },
        write: ({ gutters, room }, view) => {
          view.dom.style.setProperty("--aa-cm-gutter", `${gutters}px`);
          view.dom.style.setProperty("--aa-cm-room", `${room}px`);
        },
      });
    }

    destroy() {
      this.sizes.disconnect();
    }
  },
);

/** A rule at each level a line is indented by, drawn on the lines in view. */
function indentGuides(): Extension {
  const guidesIn = (view: EditorView): DecorationSet => {
    const step = indentStep(textOf(view.state));
    const ranges = [];
    for (const { from, to } of view.visibleRanges) {
      for (let at = from; at <= to; ) {
        const line = view.state.doc.lineAt(at);
        const levels = Math.floor((line.text.length - line.text.trimStart().length) / step);
        if (levels > 1) {
          const style = `--aa-indent:${step}ch;--aa-guides:${levels - 1}`;
          ranges.push(Decoration.line({ class: "aa-cm-guided", attributes: { style } }).range(line.from));
        }
        at = line.to + 1;
      }
    }
    return Decoration.set(ranges);
  };
  return ViewPlugin.define(
    (view) => ({
      guides: guidesIn(view),
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) this.guides = guidesIn(update.view);
      },
    }),
    { decorations: (plugin) => plugin.guides },
  );
}

/** Once a card or a change is under some lines, their tint says what was selected: the selection would run under both. */
const quietsSelection = EditorView.editorAttributes.compute([assisted], (state) => {
  const isQuiet = state.field(assisted).under.length > 0;
  return { class: isQuiet ? "aa-cm-quiet" : "" };
});

const tint = (colour: string, share: number) => `color-mix(in srgb, var(--${colour}) ${share}%, var(--surface))`;

const ASSIST_THEME = EditorView.theme({
  ".aa-cm-picked, .aa-cm-picked.cm-activeLine": { backgroundColor: tint("accent", 13) },
  ".aa-cm-cited, .aa-cm-cited.cm-activeLine": { backgroundColor: "var(--line-lit)" },
  ".aa-cm-removed, .aa-cm-removed.cm-activeLine": { backgroundColor: tint("bad", 13) },
  "&.aa-cm-quiet .cm-selectionLayer": { opacity: "0" },
  ".aa-cm-guided": {
    backgroundImage: "repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px var(--aa-indent))",
    backgroundPosition: "calc(6px + var(--aa-indent)) 0",
    backgroundSize: "calc(var(--aa-guides) * var(--aa-indent)) 100%",
    backgroundRepeat: "no-repeat",
  },
  ".aa-cm-host-part": {
    position: "sticky",
    left: "var(--aa-cm-gutter, 0px)",
    width: "var(--aa-cm-room, 100%)",
    boxSizing: "border-box",
    padding: "6px 14px 10px 8px",
    font: "400 .9rem/1.6 var(--sans)",
    whiteSpace: "normal",
    cursor: "default",
  },
  ".aa-cm-note-part": {
    position: "sticky",
    left: "var(--aa-cm-gutter, 0px)",
    width: "var(--aa-cm-room, 100%)",
    boxSizing: "border-box",
    display: "flow-root",
    paddingRight: "14px",
    whiteSpace: "normal",
    cursor: "default",
  },
  ".aa-cm-pill": {
    marginLeft: "26px",
    padding: "1px 8px",
    border: "0",
    borderRadius: "6px",
    font: ".74rem/1.5 var(--sans)",
    whiteSpace: "nowrap",
    cursor: "pointer",
    userSelect: "none",
    background: "none",
    color: "var(--muted)",
  },
  ".aa-cm-pill:hover": { textDecoration: "underline" },
  ".aa-cm-pill-failing": { background: "var(--bad-soft)", color: "var(--bad)" },
  ".aa-cm-pill-answered:hover": { color: "var(--accent-deep)" },
  ".aa-cm-pill-opens": { color: "var(--ink)", textDecoration: "underline", textUnderlineOffset: "3px" },
  ".aa-cm-added": { backgroundColor: tint("ok", 15), paddingRight: "24px" },
  ".aa-cm-added > div": { position: "relative", padding: "0 2px 0 6px", whiteSpace: "pre" },
  ".aa-cm-added i": {
    position: "sticky",
    left: "calc(var(--aa-cm-gutter, 0px) + 4px)",
    display: "inline-block",
    width: "0",
    color: "var(--ok)",
    fontStyle: "normal",
    fontWeight: "700",
    userSelect: "none",
  },
  ".aa-cm-added code": { font: "inherit", background: "none", padding: "0" },
  ".cm-tooltip": { border: "0", backgroundColor: "transparent", zIndex: "210" },
});

/** The assistant's extensions, telling `handlers` what the reader does. */
export function assistant(handlers: AssistHandlers): Extension {
  return [
    assisted,
    layer(handlers),
    toolbar,
    tellsSelection(handlers),
    fitsHosts,
    quietsSelection,
    handlers.isEditor ? indentGuides() : [],
    ASSIST_THEME,
  ];
}

/** Draws `look` over the file. */
export function showAssist(view: EditorView, look: AssistLook): void {
  view.dispatch({ effects: setAssist.of(look) });
}

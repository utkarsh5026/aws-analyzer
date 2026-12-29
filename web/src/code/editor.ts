/**
 * What a viewer of a file is to the page (`Viewer`), and the one drawn with CodeMirror 6, read-only, for the Code tab
 * and a state machine's definition; the full-window editor's is Monaco (monaco/viewer.ts). It has line numbers, folding, the cursor and selection, Ctrl F to find (find.tsx) and Ctrl G to go to a line, Lezer's colours
 * (the same `tok-*` classes the rest of the page draws code with), and the lines .../code/marks names marked in a
 * gutter of their own, a finding's sentence under its line. Ctrl or Cmd and a click on a name, or F12 on it, asks
 * where it's defined. The file's text is the editor's document, never HTML, and the marks' words go in as text. This
 * module and each language's support are loaded with import() when a file is first shown.
 */

import { defaultKeymap } from "@codemirror/commands";
import {
  ensureSyntaxTree,
  foldable,
  foldEffect,
  foldedRanges,
  foldGutter,
  foldKeymap,
  type LanguageSupport,
  syntaxHighlighting,
  unfoldAll,
  unfoldEffect,
} from "@codemirror/language";
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  RangeSet,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  GutterMarker,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  WidgetType,
} from "@codemirror/view";
import type { LineMark } from "../api/code";
import { foundRanges } from "../lib/codeTree";
import { type AssistHandlers, type AssistLook, selectionAsk, showAssist } from "./assist";
import { findInFile } from "./find";
import { gutterKind, marksByLine, notesAmong, notesDom } from "./lineNotes";
import { type OutlineItem, type PathStep, pathAt } from "./outline";
import { nameAt, outlineIn, textOf, wholeTree } from "./reading";
import { CODE_HIGHLIGHTERS } from "./tokens";

const CM_GUTTER_MARK = [
  "aa-cm-gutter-mark tw:inline-block tw:flex-none tw:w-2 tw:h-2 tw:rounded-xs",
  "tw:[:where(&).aa-cm-mark-aws]:bg-accent tw:[:where(&).aa-cm-mark-warn]:bg-warn",
  "tw:[:where(&).aa-cm-mark-warn]:rounded-[50%] tw:[:where(&).aa-cm-mark-info]:bg-muted",
  "tw:[:where(&).aa-cm-mark-info]:rounded-[50%]",
].join(" ");
const CM_MARKS = [
  "aa-cm-marks tw:[.aa-cm_&]:w-3.5 tw:[.aa-cm_&_.cm-gutterElement]:flex",
  "tw:[.aa-cm_&_.cm-gutterElement]:items-center tw:[.aa-cm_&_.cm-gutterElement]:justify-center",
].join(" ");

/** What the viewer shows and whom it tells: the file, the line to open on, a search's text to mark, the marks. */
export interface ViewerLook {
  text: string;
  language: string;
  label: string;
  line: number;
  needle: string;
  marks: LineMark[];
  wrap: boolean;
  /** Whether the full-window editor draws the whole file in small beside the code. */
  map?: boolean;
  /** Names the file among all that are read, to come back to where the reader was in it; '' starts each at its top. */
  place?: string;
}

/** What the viewer tells the page: a line number clicked, a name asked about, where the cursor is. */
export interface ViewerHandlers {
  onLine: (line: number) => void;
  onName: (name: string) => void;
  onCursor: (line: number, column: number) => void;
  /** Ctrl or Cmd and a click on a line, or F12: whether it did something, else the name there is asked for. */
  onLineAsked?: (line: number) => boolean;
  /**
   * With it, lines can be selected and asked about (assist.ts), and its `isEditor` says which viewer is made: Monaco
   * for the full-window editor (monaco/viewer.ts), else CodeMirror.
   */
  assist?: AssistHandlers | undefined;
}

/**
 * A viewer the page holds: show another look, go to a line (at the top, unfolded), fold what starts on each of some
 * lines or unfold everything, open the search panel, its file's outline, and close it.
 */
export interface Viewer {
  show: (look: ViewerLook) => Promise<void>;
  goTo: (line: number) => void;
  foldLines: (lines: number[]) => void;
  unfoldAll: () => void;
  find: () => void;
  outline: () => OutlineItem[];
  /** What a line is inside: its function, loops and conditions, outermost first. */
  path: (line: number) => PathStep[];
  /** Draws the agent's part over the file (a viewer made with `assist`). */
  assist: (look: AssistLook) => void;
  /** Scrolls so a line, or an element of the page's in the code, is in view. */
  reveal: (target: number | HTMLElement) => void;
  /** Leaves only the cursor of what's selected. */
  unselect: () => void;
  /** Lays the lines out again after the size of the code changed. */
  measure: () => void;
  destroy: () => void;
}

const LANGUAGES: Record<string, () => Promise<LanguageSupport>> = {
  python: () => import("@codemirror/lang-python").then((loaded) => loaded.python()),
  javascript: () => import("@codemirror/lang-javascript").then((loaded) => loaded.javascript()),
  jsx: () => import("@codemirror/lang-javascript").then((loaded) => loaded.javascript({ jsx: true })),
  typescript: () => import("@codemirror/lang-javascript").then((loaded) => loaded.javascript({ typescript: true })),
  tsx: () => import("@codemirror/lang-javascript").then((loaded) => loaded.javascript({ jsx: true, typescript: true })),
  json: () => import("@codemirror/lang-json").then((loaded) => loaded.json()),
  yaml: () => import("@codemirror/lang-yaml").then((loaded) => loaded.yaml()),
};

/** CodeMirror leaves the browser's own selection alone while it isn't focused, and it would cover notes put between lines. */
function forgetBrowserSelection(within: HTMLElement): void {
  const selection = getSelection();
  if (selection?.anchorNode && within.contains(selection.anchorNode)) selection.removeAllRanges();
}

const OUTLINE_PARSE_MS = 300;
const TOP_MARGIN_PX = 8;
const BLANK_LOOK: Look = { line: 0, needle: "", marks: [] };

const loadedLanguages = new Map<string, Promise<LanguageSupport>>();

function languageSupport(language: string): Promise<LanguageSupport | null> {
  const load = LANGUAGES[language];
  if (!load) return Promise.resolve(null);
  let support = loadedLanguages.get(language);
  if (!support) {
    support = load();
    loadedLanguages.set(language, support);
  }
  return support;
}

interface Look {
  line: number;
  needle: string;
  marks: LineMark[];
}

const setLook = StateEffect.define<Look>();

class NotesWidget extends WidgetType {
  constructor(readonly marks: LineMark[]) {
    super();
  }

  override eq(other: NotesWidget): boolean {
    return JSON.stringify(other.marks) === JSON.stringify(this.marks);
  }

  toDOM(): HTMLElement {
    return notesDom(this.marks);
  }
}

class MarkDot extends GutterMarker {
  constructor(readonly marks: LineMark[]) {
    super();
  }

  override eq(other: MarkDot): boolean {
    return JSON.stringify(other.marks) === JSON.stringify(this.marks);
  }

  override toDOM(): Node {
    const dot = document.createElement("span");
    dot.className = `${CM_GUTTER_MARK} aa-cm-mark-${gutterKind(this.marks)}`;
    dot.title = this.marks.map((mark) => mark.label).join(" · ");
    return dot;
  }
}

/** The look as decorations; a note goes before the next line rather than after its own, so folding its line hides it. */
function lookDecorations(state: EditorState, look: Look): DecorationSet {
  const doc = state.doc;
  const ranges = [];
  if (look.line >= 1 && look.line <= doc.lines) {
    ranges.push(
      Decoration.line({ class: "aa-cm-target tw:[.aa-cm_&]:bg-accent-soft" }).range(doc.line(look.line).from),
    );
  }
  for (const [from, to] of foundRanges(doc.toString(), look.needle)) {
    ranges.push(
      Decoration.mark({ class: "aa-code-found tw:[background:var(--code-found)] tw:rounded-xs" }).range(from, to),
    );
  }
  for (const [line, marks] of marksByLine(look.marks, doc.lines)) {
    const notes = notesAmong(marks);
    if (!notes.length) continue;
    const isLast = line === doc.lines;
    const widget = Decoration.widget({ widget: new NotesWidget(notes), block: true, side: isLast ? 1 : -1 });
    ranges.push(widget.range(isLast ? doc.line(line).to : doc.line(line + 1).from));
  }
  return Decoration.set(ranges, true);
}

const looks = StateField.define<Look>({
  create: () => BLANK_LOOK,
  update: (look, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setLook)) return effect.value;
    return look;
  },
});

const lookLayer = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    const isNewLook = transaction.effects.some((effect) => effect.is(setLook));
    if (isNewLook || transaction.docChanged) return lookDecorations(transaction.state, transaction.state.field(looks));
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function markGutter(): Extension {
  return gutter({
    class: CM_MARKS,
    markers: (view) => {
      const doc = view.state.doc;
      const dots = [...marksByLine(view.state.field(looks).marks, doc.lines)].map(([line, marks]) =>
        new MarkDot(marks).range(doc.line(line).from),
      );
      return RangeSet.of(dots, true);
    },
  });
}

const PAGE_THEME = EditorView.theme({
  "&": {
    backgroundColor: "var(--surface)",
    color: "var(--ink)",
    fontSize: "var(--aa-code-size, .8rem)",
    height: "100%",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.6" },
  ".cm-gutters": {
    userSelect: "none",
    backgroundColor: "var(--paper)",
    color: "var(--muted)",
    borderRight: "1px solid var(--line)",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent-soft) 45%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--accent-soft)", color: "var(--accent-deep)" },
  ".cm-lineNumbers .cm-gutterElement": { cursor: "pointer", paddingLeft: "10px" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--code-found)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--code-found) 55%, transparent)" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--paper-2)", border: "1px solid var(--line)", color: "var(--muted)" },
});

function asksForName(handlers: ViewerHandlers): Extension {
  const ask = (view: EditorView, position: number): boolean => {
    if (handlers.onLineAsked?.(view.state.doc.lineAt(position).number)) return true;
    const name = nameAt(view.state, position);
    if (name) handlers.onName(name);
    return Boolean(name);
  };
  return [
    EditorView.domEventHandlers({
      click: (event, view) => {
        if (!(event.ctrlKey || event.metaKey)) return false;
        const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
        return position !== null && ask(view, position);
      },
    }),
    keymap.of([{ key: "F12", run: (view) => ask(view, view.state.selection.main.head) }]),
  ];
}

function tellsCursor(handlers: ViewerHandlers): Extension {
  return EditorView.updateListener.of((update) => {
    if (!update.selectionSet && !update.docChanged) return;
    const head = update.state.selection.main.head;
    const line = update.state.doc.lineAt(head);
    handlers.onCursor(line.number, head - line.from + 1);
  });
}

function clickableNumbers(handlers: ViewerHandlers): Extension {
  return lineNumbers({
    domEventHandlers: {
      click: (view, block, event) => {
        const number = view.state.doc.lineAt(block.from).number;
        if (handlers.assist && (event as MouseEvent).shiftKey) selectToLine(view, number);
        else handlers.onLine(number);
        return true;
      },
    },
  });
}

function selectToLine(view: EditorView, number: number): void {
  const { doc, selection } = view.state;
  const from = doc.lineAt(selection.main.anchor);
  const to = doc.line(number);
  const range =
    to.from >= from.from ? EditorSelection.range(from.from, to.to) : EditorSelection.range(from.to, to.from);
  view.dispatch({ selection: range });
}

function goToLine(view: EditorView, line: number): void {
  if (line < 1 || line > view.state.doc.lines) return;
  const position = view.state.doc.line(line).from;
  view.dispatch({
    selection: EditorSelection.cursor(position),
    effects: EditorView.scrollIntoView(position, { y: "center" }),
  });
}

/** Moves the cursor to a line at the top of the view, unfolding what's folded on it or around it. */
function openLine(view: EditorView, number: number): void {
  if (number < 1 || number > view.state.doc.lines) return;
  const line = view.state.doc.line(number);
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(line.from, line.to, (from, to) => {
    effects.push(unfoldEffect.of({ from, to }));
  });
  effects.push(EditorView.scrollIntoView(line.from, { y: "start", yMargin: TOP_MARGIN_PX }));
  view.dispatch({ selection: EditorSelection.cursor(line.from), effects });
}

function foldLines(view: EditorView, lines: number[]): void {
  ensureSyntaxTree(view.state, view.state.doc.length, OUTLINE_PARSE_MS);
  const effects = lines.flatMap((number) => {
    const line = view.state.doc.line(number);
    const range = foldable(view.state, line.from, line.to);
    return range ? [foldEffect.of(range)] : [];
  });
  view.dispatch({ effects });
}

const REVEAL_MARGIN_PX = 18;

/** Where the reader was in each file, by its look's `place`. */
const placesLeft = new Map<string, { top: number; head: number }>();

function leavePlace(view: EditorView, place: string | undefined): void {
  if (place) placesLeft.set(place, { top: view.scrollDOM.scrollTop, head: view.state.selection.main.head });
}

/** Puts the reader back where they were in the file now shown, or at its top. */
function returnTo(view: EditorView, place: string | undefined): void {
  const { top, head } = (place && placesLeft.get(place)) || { top: 0, head: 0 };
  view.dispatch({ selection: EditorSelection.cursor(Math.min(head, view.state.doc.length)) });
  view.scrollDOM.scrollTop = top;
}

/** Scrolls as little as it takes to show an element that's in the code, its top first when it's taller than the view. */
function revealElement(view: EditorView, element: HTMLElement): void {
  view.requestMeasure({
    read: () => {
      const box = element.getBoundingClientRect();
      const seen = view.scrollDOM.getBoundingClientRect();
      const below = box.bottom + REVEAL_MARGIN_PX - seen.bottom;
      const room = box.top - REVEAL_MARGIN_PX - seen.top;
      return room < 0 ? room : Math.max(0, Math.min(below, room));
    },
    write: (by) => {
      if (by) view.scrollDOM.scrollTop += by;
    },
  });
}

function reveal(view: EditorView, target: number | HTMLElement): void {
  if (typeof target !== "number") {
    revealElement(view, target);
    return;
  }
  const line = view.state.doc.line(Math.min(Math.max(1, target), view.state.doc.lines));
  view.dispatch({
    effects: EditorView.scrollIntoView(line.from, { y: "nearest", yMargin: 4 * view.defaultLineHeight }),
  });
}

/** A read-only editor in `parent` showing `look`, telling `handlers` what the reader does in it. */
export async function createViewer(parent: HTMLElement, look: ViewerLook, handlers: ViewerHandlers): Promise<Viewer> {
  const languageSlot = new Compartment();
  const wrapSlot = new Compartment();
  const labelSlot = new Compartment();
  const support = await languageSupport(look.language);
  let shown = look;
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: look.text,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editorAttributes.of({ class: "aa-cm" }),
        labelSlot.of(EditorView.contentAttributes.of({ "aria-label": look.label })),
        looks,
        lookLayer,
        markGutter(),
        clickableNumbers(handlers),
        foldGutter(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        highlightSelectionMatches(),
        findInFile(),
        keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
        ...CODE_HIGHLIGHTERS.map((highlighter) => syntaxHighlighting(highlighter)),
        languageSlot.of(support ?? []),
        wrapSlot.of(look.wrap ? EditorView.lineWrapping : []),
        asksForName(handlers),
        tellsCursor(handlers),
        PAGE_THEME,
        handlers.assist ? selectionAsk(handlers.assist) : [],
      ],
    }),
  });

  const show = async (next: ViewerLook) => {
    const nextSupport = next.language === shown.language ? null : await languageSupport(next.language);
    const effects: StateEffect<unknown>[] = [setLook.of({ line: next.line, needle: next.needle, marks: next.marks })];
    if (next.place !== shown.place) leavePlace(view, shown.place);
    if (next.language !== shown.language) effects.push(languageSlot.reconfigure(nextSupport ?? []));
    if (next.wrap !== shown.wrap) effects.push(wrapSlot.reconfigure(next.wrap ? EditorView.lineWrapping : []));
    if (next.label !== shown.label) {
      effects.push(labelSlot.reconfigure(EditorView.contentAttributes.of({ "aria-label": next.label })));
    }
    const isNewText = next.text !== view.state.doc.toString();
    const isNewLine = isNewText || next.line !== shown.line;
    const changes = { from: 0, to: view.state.doc.length, insert: next.text };
    view.dispatch(isNewText ? { changes, effects } : { effects });
    if (isNewText && !next.line) returnTo(view, next.place);
    if (isNewLine) goToLine(view, next.line);
    shown = next;
  };

  view.dispatch({ effects: setLook.of({ line: look.line, needle: look.needle, marks: look.marks }) });
  if (look.place && !look.line) returnTo(view, look.place);
  goToLine(view, look.line);
  return {
    show,
    goTo: (line) => openLine(view, line),
    foldLines: (lines) => foldLines(view, lines),
    unfoldAll: () => {
      unfoldAll(view);
    },
    find: () => {
      openSearchPanel(view);
    },
    outline: () => outlineIn(view.state),
    path: (number) => {
      const line = view.state.doc.line(Math.min(Math.max(1, number), view.state.doc.lines));
      const start = line.from + (line.text.length - line.text.trimStart().length);
      return pathAt(wholeTree(view.state), textOf(view.state), start);
    },
    assist: (next) => {
      if (handlers.assist) showAssist(view, next);
    },
    reveal: (target) => reveal(view, target),
    unselect: () => {
      view.dispatch({ selection: EditorSelection.cursor(view.state.selection.main.head) });
      forgetBrowserSelection(view.contentDOM);
    },
    measure: () => view.requestMeasure(),
    destroy: () => {
      leavePlace(view, shown.place);
      view.destroy();
    },
  };
}

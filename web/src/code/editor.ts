/**
 * A file of a Lambda function's package in a read-only CodeMirror 6 editor, for the Code tab and its full-window
 * editor: line numbers, folding, the cursor and selection, Ctrl F to find and Ctrl G to go to a line, Lezer's colours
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
  syntaxTree,
  unfoldAll,
  unfoldEffect,
} from "@codemirror/language";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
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
import { type OutlineItem, outlineOf } from "./outline";
import { CODE_HIGHLIGHTERS } from "./tokens";

const CM_NOTE = [
  "aa-cm-note tw:max-w-[72ch] tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper",
  "tw:[font:.8rem/1.5_var(--sans)] tw:whitespace-normal tw:text-ink",
  "tw:[:where(&).aa-cm-note-warn]:[background:color-mix(in_srgb,var(--warn)_10%,var(--surface))]",
  "tw:[:where(&).aa-cm-note-warn]:[border-color:color-mix(in_srgb,var(--warn)_35%,var(--surface))]",
].join(" ");
const CM_DOT = [
  "aa-cm-dot tw:[.aa-cm-note_&]:inline-block tw:[.aa-cm-note_&]:w-[7px] tw:[.aa-cm-note_&]:h-[7px]",
  "tw:[.aa-cm-note_&]:mr-[7px] tw:[.aa-cm-note_&]:rounded-[50%] tw:[.aa-cm-note_&]:bg-muted",
  "tw:[.aa-cm-note_&]:[vertical-align:.1em] tw:[.aa-cm-note-warn_&]:bg-warn",
].join(" ");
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
}

/** What the viewer tells the page: a line number clicked, a name asked about, where the cursor is. */
export interface ViewerHandlers {
  onLine: (line: number) => void;
  onName: (name: string) => void;
  onCursor: (line: number, column: number) => void;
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

const NAME_NODES = new Set([
  "VariableName",
  "PropertyName",
  "VariableDefinition",
  "PropertyDefinition",
  "TypeName",
  "TypeDefinition",
]);
const NOTE_KINDS = new Set(["warn", "info"]);
const OUTLINE_PARSE_MS = 300;
const TOP_MARGIN_PX = 8;
const GUTTER_ORDER: LineMark["kind"][] = ["warn", "aws", "info"];
const BLANK_LOOK: Omit<ViewerLook, "text" | "language" | "label" | "wrap"> = { line: 0, needle: "", marks: [] };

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
    const box = document.createElement("div");
    box.className = "aa-cm-notes tw:flex tw:flex-col tw:gap-1 tw:pt-1 tw:pr-4 tw:pb-1.5 tw:pl-1";
    for (const mark of this.marks) {
      const note = document.createElement("div");
      note.className = `${CM_NOTE} aa-cm-note-${mark.kind}`;
      const dot = document.createElement("span");
      dot.className = CM_DOT;
      dot.setAttribute("aria-hidden", "true");
      const label = document.createElement("strong");
      label.textContent = `${mark.label}. `;
      const detail = document.createElement("span");
      detail.textContent = mark.detail;
      note.append(dot, label, detail);
      box.append(note);
    }
    return box;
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
    const kinds = new Set(this.marks.map((mark) => mark.kind));
    const kind = GUTTER_ORDER.find((each) => kinds.has(each)) ?? "info";
    const dot = document.createElement("span");
    dot.className = `${CM_GUTTER_MARK} aa-cm-mark-${kind}`;
    dot.title = this.marks.map((mark) => mark.label).join(" · ");
    return dot;
  }
}

function marksByLine(marks: LineMark[], lines: number): Map<number, LineMark[]> {
  const byLine = new Map<number, LineMark[]>();
  for (const mark of marks) {
    if (mark.line < 1 || mark.line > lines) continue;
    byLine.set(mark.line, [...(byLine.get(mark.line) ?? []), mark]);
  }
  return byLine;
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
    const notes = marks.filter((mark) => NOTE_KINDS.has(mark.kind));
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
      const dots = [...marksByLine(view.state.field(looks).marks, doc.lines)].sort(([one], [other]) => one - other);
      return RangeSet.of(dots.map(([line, marks]) => new MarkDot(marks).range(doc.line(line).from)));
    },
  });
}

/** The name the cursor or a click is on, from the syntax tree; '' when it isn't on one. */
function nameAt(state: EditorState, position: number): string {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    const node = tree.resolveInner(position, side);
    if (NAME_NODES.has(node.name)) return state.sliceDoc(node.from, node.to);
  }
  return "";
}

const PAGE_THEME = EditorView.theme({
  "&": { backgroundColor: "var(--surface)", color: "var(--ink)", fontSize: ".8rem", height: "100%" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.6" },
  ".cm-gutters": { backgroundColor: "var(--paper)", color: "var(--muted)", borderRight: "1px solid var(--line)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent-soft) 45%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--accent-soft)", color: "var(--accent-deep)" },
  ".cm-lineNumbers .cm-gutterElement": { cursor: "pointer", paddingLeft: "10px" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--code-found)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--code-found) 55%, transparent)" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--paper-2)", border: "1px solid var(--line)", color: "var(--muted)" },
  ".cm-panels": { backgroundColor: "var(--paper)", color: "var(--ink)", fontFamily: "var(--sans)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--line)" },
  ".cm-searchMatch": { backgroundColor: "var(--code-found)", outline: "1px solid var(--warn)" },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--accent-soft)",
    outline: "2px solid var(--accent)",
  },
});

function asksForName(handlers: ViewerHandlers): Extension {
  const ask = (view: EditorView, position: number): boolean => {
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
      click: (view, block) => {
        handlers.onLine(view.state.doc.lineAt(block.from).number);
        return true;
      },
    },
  });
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

/** A read-only editor in `parent` showing `look`, telling `handlers` what the reader does in it. */
export async function createViewer(parent: HTMLElement, look: ViewerLook, handlers: ViewerHandlers): Promise<Viewer> {
  const languageSlot = new Compartment();
  const wrapSlot = new Compartment();
  const labelSlot = new Compartment();
  const support = await languageSupport(look.language);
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
        search({ top: true }),
        keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
        ...CODE_HIGHLIGHTERS.map((highlighter) => syntaxHighlighting(highlighter)),
        languageSlot.of(support ?? []),
        wrapSlot.of(look.wrap ? EditorView.lineWrapping : []),
        asksForName(handlers),
        tellsCursor(handlers),
        PAGE_THEME,
      ],
    }),
  });
  let shown = look;

  const show = async (next: ViewerLook) => {
    const nextSupport = next.language === shown.language ? null : await languageSupport(next.language);
    const effects: StateEffect<unknown>[] = [setLook.of({ line: next.line, needle: next.needle, marks: next.marks })];
    if (next.language !== shown.language) effects.push(languageSlot.reconfigure(nextSupport ?? []));
    if (next.wrap !== shown.wrap) effects.push(wrapSlot.reconfigure(next.wrap ? EditorView.lineWrapping : []));
    if (next.label !== shown.label) {
      effects.push(labelSlot.reconfigure(EditorView.contentAttributes.of({ "aria-label": next.label })));
    }
    const isNewText = next.text !== view.state.doc.toString();
    const isNewLine = isNewText || next.line !== shown.line;
    const changes = { from: 0, to: view.state.doc.length, insert: next.text };
    view.dispatch(isNewText ? { changes, effects } : { effects });
    if (isNewText && !next.line) view.scrollDOM.scrollTop = 0;
    if (isNewLine) goToLine(view, next.line);
    shown = next;
  };

  view.dispatch({ effects: setLook.of({ line: look.line, needle: look.needle, marks: look.marks }) });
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
    outline: () => {
      const tree = ensureSyntaxTree(view.state, view.state.doc.length, OUTLINE_PARSE_MS) ?? syntaxTree(view.state);
      return outlineOf(tree, view.state.doc.toString());
    },
    destroy: () => view.destroy(),
  };
}

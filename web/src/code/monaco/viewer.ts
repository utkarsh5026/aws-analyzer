/**
 * A file in the full-window code editor: Monaco, read-only, behind the same `Viewer` the page's CodeMirror viewer has.
 * Its colours, outline and hover details come from Lezer (language.ts), its look from the page's colours (colours.ts),
 * and the agent's part and the marks' notes are laid in the code by parts.ts. Loaded with import() when the editor first
 * opens, since Monaco is about a megabyte.
 */

import type { LineMark } from "../../api/code";
import type { LineRange } from "../../lib/codeAsk";
import { foundRanges } from "../../lib/codeTree";
import { type AssistHandlers, type AssistLook, NO_ASSIST } from "../assist";
import type { Viewer, ViewerHandlers, ViewerLook } from "../editor";
import { gutterKind, marksByLine, notesAmong, notesDom } from "../lineNotes";
import type { NameFacts, ParsedFile } from "../parsed";
import { RULER, takeColours, watchLook } from "./colours";
import { type CodeEditor, monaco } from "./core";
import { FileLanguage } from "./language";
import { LinePills, LinesAdded, type Part, PartsUnder, SelectionBar } from "./parts";
import "./monaco.css";

const LINE_HEIGHT = 1.5;
const TOP_MARGIN_PX = 8;
const REVEAL_MARGIN_PX = 18;
const HOVER_MS = 450;
const HEADERS_KEPT = 2;
const FIRST_NOTE = 1;
const FIRST_ASSIST = 1000;
const { MouseTargetType } = monaco.editor;
const RULER_LANE = monaco.editor.OverviewRulerLane.Right;
const MAP_PLACE = monaco.editor.MinimapPosition.Inline;

type Decoration = monaco.editor.IModelDeltaDecoration;

/** Where the reader was in each file, by its look's `place`. */
const placesLeft = new Map<string, monaco.editor.ICodeEditorViewState>();

function fontIn(within: HTMLElement) {
  const probe = document.createElement("span");
  probe.style.cssText =
    "position:absolute;visibility:hidden;font-size:var(--aa-code-size,.8rem);font-family:var(--mono)";
  within.append(probe);
  const { fontSize, fontFamily } = getComputedStyle(probe);
  probe.remove();
  const size = Number.parseFloat(fontSize);
  return { fontSize: size, fontFamily, lineHeight: Math.round(size * LINE_HEIGHT) };
}

function newEditor(parent: HTMLElement, look: ViewerLook, language: string): CodeEditor {
  return monaco.editor.create(parent, {
    value: look.text,
    language,
    ...fontIn(parent),
    ariaLabel: look.label,
    automaticLayout: true,
    contextmenu: false,
    cursorSurroundingLines: 2,
    find: { addExtraSpaceOnTop: false },
    glyphMargin: true,
    guides: { indentation: true },
    hover: { delay: HOVER_MS },
    lineDecorationsWidth: 16,
    lineNumbersMinChars: 4,
    maxTokenizationLineLength: Number.MAX_SAFE_INTEGER,
    minimap: { enabled: look.map ?? false, renderCharacters: false },
    occurrencesHighlight: "singleFile",
    overviewRulerBorder: false,
    padding: { top: 4, bottom: 4 },
    readOnly: true,
    readOnlyMessage: { value: "This is the code as it's deployed, to read: nothing here can be changed." },
    renderLineHighlight: "all",
    renderWhitespace: "none",
    scrollBeyondLastLine: false,
    scrollbar: { horizontalScrollbarSize: 9, verticalScrollbarSize: 12 },
    selectOnLineNumbers: false,
    stickyScroll: { enabled: true, maxLineCount: HEADERS_KEPT },
    unusualLineTerminators: "off",
    wordWrap: look.wrap ? "on" : "off",
  });
}

function wholeLine(line: number, options: monaco.editor.IModelDecorationOptions): Decoration {
  return { range: new monaco.Range(line, 1, line, 1), options: { isWholeLine: true, ...options } };
}

function inRuler(id: string): monaco.editor.IModelDecorationOptions {
  return {
    overviewRuler: { color: { id }, position: RULER_LANE },
    minimap: { color: { id }, position: MAP_PLACE },
  };
}

/** What a gutter's dot says, shown as it's written: a call's underscores aren't Markdown's. */
function plainWords(text: string): monaco.IMarkdownString {
  return { value: text.replace(/[\\`*_{}[\]()#+\-.!|<>&~]/g, "\\$&") };
}

function gutterDot(line: number, kind: string, says: string): Decoration {
  const ruler = kind === "failing" || kind === "warn" ? inRuler(RULER[kind]) : {};
  return wholeLine(line, {
    glyphMarginClassName: `aa-cm-gutter-mark aa-cm-mark-${kind}`,
    glyphMarginHoverMessage: plainWords(says),
    ...ruler,
  });
}

/** The file's own look: the line opened, the words searched for and a dot beside each marked line. */
function lookDecorations(file: ParsedFile, look: ViewerLook, failing: Map<number, string>): Decoration[] {
  const target = look.line >= 1 && look.line <= file.lines ? [wholeLine(look.line, { className: "aa-cm-target" })] : [];
  const found = foundRanges(look.text, look.needle).map(([from, to]) => {
    const [start, end] = [file.placeOf(from), file.placeOf(to)];
    const range = new monaco.Range(start.line, start.column, end.line, end.column);
    return { range, options: { inlineClassName: "aa-code-found" } };
  });
  const dots = [...marksByLine(look.marks, file.lines)]
    .filter(([line]) => !failing.has(line))
    .map(([line, marks]) => gutterDot(line, gutterKind(marks), marks.map((mark) => mark.label).join(" · ")));
  const failed = [...failing]
    .filter(([line]) => line <= file.lines)
    .map(([line, says]) => gutterDot(line, "failing", says));
  return [...target, ...found, ...dots, ...failed];
}

function assistDecorations({ picked, cited, removed }: AssistLook, lines: number): Decoration[] {
  const each = (range: LineRange | null, options: monaco.editor.IModelDecorationOptions) => {
    if (!range || range.first > lines) return [];
    return [{ range: new monaco.Range(range.first, 1, Math.min(range.last, lines), 1), options }];
  };
  const gone = removed.filter((line) => line >= 1 && line <= lines);
  return [
    ...each(picked, { isWholeLine: true, className: "aa-cm-picked", ...inRuler(RULER.picked) }),
    ...each(cited, { isWholeLine: true, className: "aa-cm-cited" }),
    ...gone.map((line) => wholeLine(line, { className: "aa-cm-removed" })),
  ];
}

function noteParts(marks: LineMark[], lines: number): Part[] {
  return [...marksByLine(marks, lines)].flatMap(([line, here]) => {
    const notes = notesAmong(here);
    return notes.length ? [{ line, host: notesDom(notes), order: FIRST_NOTE }] : [];
  });
}

/** The lines the selection covers, null when it's only a cursor; a line it ends before isn't one. */
function selectedLines(editor: CodeEditor): LineRange | null {
  const selection = editor.getSelection();
  if (!selection || selection.isEmpty()) return null;
  const { startLineNumber: first, endLineNumber, endColumn } = selection;
  return { first, last: endColumn === 1 ? endLineNumber - 1 : endLineNumber };
}

/** Whether the reader is in the find box, whose matches are selected one after another without being picked. */
function isFinding(): boolean {
  return Boolean(document.activeElement?.closest(".find-widget"));
}

/** Tells of a selection once it's made: while the mouse is down it's still changing. */
function tellSelection(editor: CodeEditor, handlers: AssistHandlers): void {
  let isHeld = false;
  let told = "null";
  const tell = () => {
    const lines = isFinding() ? null : selectedLines(editor);
    const now = JSON.stringify(lines);
    if (now === told) return;
    told = now;
    handlers.onSelect(lines);
  };
  const letGo = () => {
    isHeld = false;
    setTimeout(tell);
  };
  editor.onMouseDown(() => {
    isHeld = true;
    window.addEventListener("mouseup", letGo, { once: true });
  });
  editor.onDidChangeCursorSelection(() => {
    if (!isHeld) tell();
  });
}

function selectToLine(editor: CodeEditor, line: number): void {
  const from = editor.getSelection()?.selectionStartLineNumber ?? line;
  const end = (at: number) => editor.getModel()?.getLineMaxColumn(at) ?? 1;
  const isDown = line >= from;
  editor.setSelection(
    isDown ? new monaco.Selection(from, 1, line, end(line)) : new monaco.Selection(from, end(from), line, 1),
  );
}

/** A click on a line's number, and Ctrl or Cmd and a click, or F12, on a name or a line that opens something. */
function tellClicks(editor: CodeEditor, language: FileLanguage, handlers: ViewerHandlers): void {
  const ask = ({ lineNumber, column }: monaco.IPosition) => {
    if (handlers.onLineAsked?.(lineNumber)) return;
    const found = language.file.nameAt(lineNumber, column);
    if (found) handlers.onName(found.name);
  };
  editor.onMouseUp(({ target, event }) => {
    if (!target.position || !event.leftButton) return;
    if (target.type === MouseTargetType.GUTTER_LINE_NUMBERS) {
      if (event.shiftKey) selectToLine(editor, target.position.lineNumber);
      else handlers.onLine(target.position.lineNumber);
    } else if (target.type === MouseTargetType.CONTENT_TEXT && (event.ctrlKey || event.metaKey)) ask(target.position);
  });
  editor.onKeyDown((event) => {
    const position = editor.getPosition();
    if (event.keyCode !== monaco.KeyCode.F12 || !position) return;
    event.preventDefault();
    ask(position);
  });
}

function factWords({ line, isDefined, uses }: NameFacts): string {
  const where = isDefined ? `Defined on line ${line}` : `First named on line ${line}`;
  const used = uses > 1 ? `named ${uses.toLocaleString("en-US")} times in this file` : "named only here in this file";
  return `${where} · ${used}`;
}

/** What there is to say about the place the mouse rests on; null when that's nothing. */
function hoverAt(language: FileLanguage, look: ViewerLook, line: number, column: number) {
  const name = language.file.nameAt(line, column);
  if (!name) return null;
  const facts = language.file.factsOf(name);
  const calls = look.marks.filter((mark) => mark.kind === "aws" && mark.line === line);
  if (!facts && !calls.length) return null;
  const range = new monaco.Range(line, name.column, line, name.column + name.name.length);
  const about = facts ? [language.asMarkdown(facts.line), plainWords(factWords(facts))] : [];
  const canAsk = facts && look.language === "python";
  const hint = canAsk ? [plainWords("Ctrl click to see every place that uses it")] : [];
  const called = calls.map((call) => plainWords(`${call.label}: ${call.detail}`));
  return { range, contents: [...about, ...called, ...hint] };
}

/** The mouse wheel over a card in the code scrolls the code, unless something in the card scrolls. */
function scrollsUnderParts(editor: CodeEditor, parent: HTMLElement): void {
  const scrollsItself = (from: Element | null): boolean => {
    for (let each = from; each && !each.classList.contains("aa-mc-part"); each = each.parentElement) {
      if (each.scrollHeight > each.clientHeight && /auto|scroll/.test(getComputedStyle(each).overflowY)) return true;
    }
    return false;
  };
  parent.addEventListener(
    "wheel",
    (event) => {
      const target = event.target as Element;
      if (event.ctrlKey || !target.closest(".aa-mc-part") || scrollsItself(target)) return;
      event.preventDefault();
      editor.setScrollTop(editor.getScrollTop() + event.deltaY);
    },
    { passive: false },
  );
}

/** Everything drawn over one file, drawn again as its look or the agent's part changes. */
class Layers {
  readonly parts: PartsUnder;
  readonly added: LinesAdded;
  private readonly look: monaco.editor.IEditorDecorationsCollection;
  private readonly agent: monaco.editor.IEditorDecorationsCollection;
  private readonly pills: LinePills;
  private readonly bar: SelectionBar;
  private notes: Part[] = [];
  private notesOf = "";
  private assist: AssistLook = NO_ASSIST;

  constructor(
    readonly editor: CodeEditor,
    readonly frame: HTMLElement,
    handlers: ViewerHandlers,
  ) {
    this.parts = new PartsUnder(editor);
    this.added = new LinesAdded(editor);
    this.look = editor.createDecorationsCollection();
    this.agent = editor.createDecorationsCollection();
    this.pills = new LinePills(editor, (pill) => handlers.assist?.onPill(pill));
    this.bar = new SelectionBar(editor);
  }

  showLook(file: ParsedFile, look: ViewerLook): void {
    const failing = this.assist.pills.filter((pill) => pill.kind === "failing");
    this.look.set(lookDecorations(file, look, new Map(failing.map((pill) => [pill.line, pill.text]))));
    const notesOf = JSON.stringify([file.lines, look.marks]);
    if (notesOf === this.notesOf) return;
    this.notesOf = notesOf;
    this.notes = noteParts(look.marks, file.lines);
    this.placeParts();
  }

  showAssist(file: ParsedFile, look: ViewerLook, assist: AssistLook): void {
    this.assist = assist;
    this.agent.set(assistDecorations(assist, file.lines));
    this.pills.show(assist.pills.filter((pill) => pill.line <= file.lines));
    this.added.show(assist.added);
    this.bar.show(assist.bar && assist.bar.line <= file.lines ? assist.bar : null);
    this.placeParts();
    this.frame.classList.toggle("aa-mc-quiet", assist.under.length > 0);
    this.showLook(file, look);
  }

  private placeParts(): void {
    const under = this.assist.under.map((placed, index) => ({ ...placed, order: FIRST_ASSIST + index }));
    this.parts.show([...this.notes, ...under]);
  }
}

/** Scrolls as little as it takes to show an element that's in the code, its top first when it's taller than the view. */
function revealElement(editor: CodeEditor, parts: PartsUnder, element: HTMLElement): void {
  const line = parts.lineOf(element);
  if (line === null) return;
  editor.revealLineInCenterIfOutsideViewport(Math.max(1, line));
  editor.render();
  const box = element.getBoundingClientRect();
  const seen = editor.getContainerDomNode().getBoundingClientRect();
  const below = box.bottom + REVEAL_MARGIN_PX - seen.bottom;
  const room = box.top - REVEAL_MARGIN_PX - seen.top;
  const by = room < 0 ? room : Math.max(0, Math.min(below, room));
  if (by) editor.setScrollTop(editor.getScrollTop() + by);
}

/** Puts the cursor on a line in the middle of the view. */
function goToLine(editor: CodeEditor, line: number, lines: number): void {
  if (line < 1 || line > lines) return;
  editor.setPosition({ lineNumber: line, column: 1 });
  editor.revealLineInCenter(line);
}

/** Puts the reader back where they were in the file now shown, or at its top. */
function returnTo(editor: CodeEditor, place: string | undefined): void {
  const left = place && placesLeft.get(place);
  if (left) editor.restoreViewState(left);
  else editor.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
}

/** A read-only editor in `parent` showing `look`, telling `handlers` what the reader does in it. */
export async function createMonacoViewer(
  parent: HTMLElement,
  look: ViewerLook,
  handlers: ViewerHandlers,
): Promise<Viewer> {
  let shown = look;
  const frame = document.createElement("div");
  frame.className = "aa-mc";
  parent.append(frame);
  takeColours(frame);
  const language = new FileLanguage((line, column) => hoverAt(language, shown, line, column));
  const editor = newEditor(frame, look, language.id);
  const layers = new Layers(editor, frame, handlers);
  let reading = language.read(look.text, look.language);

  const leavePlace = () => {
    const state = editor.saveViewState();
    if (shown.place && state) placesLeft.set(shown.place, state);
  };
  const takeLook = () => {
    const font = fontIn(frame);
    frame.style.setProperty("--aa-mc-line", `${font.lineHeight}px`);
    editor.updateOptions(font);
    takeColours(frame);
    layers.added.draw();
  };
  const show = async (next: ViewerLook) => {
    const isNewText = next.text !== shown.text;
    const isNewLine = isNewText || next.line !== shown.line;
    if (next.place !== shown.place) leavePlace();
    shown = next;
    if (isNewText) {
      reading = language.read(next.text, next.language);
      editor.getModel()?.setValue(next.text);
      editor.getModel()?.detectIndentation(true, 4);
    }
    editor.updateOptions({
      ariaLabel: next.label,
      wordWrap: next.wrap ? "on" : "off",
      minimap: { enabled: next.map ?? false },
    });
    layers.showLook(language.file, next);
    if (isNewText && !next.line) returnTo(editor, next.place);
    if (isNewLine) goToLine(editor, next.line, language.file.lines);
    await reading;
  };

  tellClicks(editor, language, handlers);
  editor.onDidChangeCursorPosition(({ position }) => handlers.onCursor(position.lineNumber, position.column));
  if (handlers.assist) tellSelection(editor, handlers.assist);
  scrollsUnderParts(editor, frame);
  takeLook();
  const stopWatching = watchLook(frame, takeLook);
  document.fonts.load(`${fontIn(frame).fontSize}px ${fontIn(frame).fontFamily}`).then(() => {
    monaco.editor.remeasureFonts();
  });
  layers.showLook(language.file, look);
  if (look.place && !look.line) returnTo(editor, look.place);
  goToLine(editor, look.line, language.file.lines);

  return {
    show,
    goTo: (line) => {
      const { lines } = language.file;
      if (line < 1 || line > lines) return;
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.setScrollTop(editor.getTopForLineNumber(line) - TOP_MARGIN_PX);
    },
    foldLines: (lines) => editor.trigger("aa", "editor.fold", { levels: 1, selectionLines: lines.map((at) => at - 1) }),
    unfoldAll: () => editor.trigger("aa", "editor.unfoldAll", null),
    find: () => {
      editor.focus();
      editor.trigger("aa", "actions.find", null);
    },
    outline: () => language.file.outline(),
    path: (line) => language.file.path(line),
    assist: (next) => layers.showAssist(language.file, shown, next),
    reveal: (target) => {
      if (typeof target === "number") editor.revealLineInCenterIfOutsideViewport(language.file.clamp(target));
      else revealElement(editor, layers.parts, target);
    },
    unselect: () => {
      const position = editor.getPosition();
      if (position) editor.setPosition(position);
    },
    measure: takeLook,
    destroy: () => {
      leavePlace();
      stopWatching();
      layers.parts.dispose();
      editor.getModel()?.dispose();
      editor.dispose();
      language.dispose();
      frame.remove();
    },
  };
}

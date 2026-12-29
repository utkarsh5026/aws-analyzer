/**
 * The code editor, in its two places: full window over a function's Code tab (editor=1 in the address), with that
 * function's code, and on its own page (CodeEditorPage), under the row of tabs, with anything readable (with=): functions'
 * code, state machines' definitions and S3 files (lib/editorThings.ts). Opening a second thing on the first moves them
 * both to the second. A tree of files each at the left, any of
 * their files as tabs, a second file beside the first (beside=), and one box for files, lines, commands and functions
 * (CodePalette: Ctrl P, Ctrl O, Ctrl Shift P). Whichever pane was last clicked is what the outline, the status line, Find and the
 * chat are about. Each file is Monaco, read-only (CodeView): Ctrl F finds in it, Ctrl G goes to a line, and Ctrl or
 * Cmd and a click on a Python name, or F12, shows where it's defined. Its theme and size are the reader's
 * (EditorTheme). Esc closes the box, then what the agent has open, then the name's panel, then the full-window editor; the page of its own
 * closes with its tab, so Esc never loses what's open.
 *
 * The agent is in the editor (ask/): select lines for the toolbar under them, Ctrl K to ask about them, Ctrl I for the
 * chat, which is a panel beside the code, a tab of its own or notes in the code. A conversation is about one function, so
 * with two functions side by side each pane has its own, and a definition or an S3 file has none (PlainFile).
 */

import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, LineMark, PageFile } from "../../api/code";
import type { Viewer } from "../../code/editor";
import type { OutlineItem } from "../../code/outline";
import { type CodeLines, type FailingLine, failingLines, placeOf } from "../../lib/codeAsk";
import { filesWarned, withoutTab, withTab } from "../../lib/codeEditor";
import { clampSideWidth, DEFAULT_SIDE_WIDTH } from "../../lib/codeLook";
import { languageOf } from "../../lib/codeTree";
import {
  besideFunction,
  functionLabel,
  functionOption,
  functionsOpen,
  NO_FUNCTION,
  readTab,
  shownFunction,
  tabKey,
  tabsOfOpen,
  withFunction,
  withoutFunction,
  workspaceRoute,
} from "../../lib/codeWorkspace";
import { isFunctionThing, thingKind } from "../../lib/editorThings";
import { fileLine } from "../../lib/formatJson";
import { codeChat, codeLook, editorFiles, keepEditorFiles, setCodeChat, setCodeLook } from "../../state";
import { PanelEdge } from "../agent/PanelEdge";
import { ActivityBar, panelLabel, type SidePanel } from "../editor/ActivityBar";
import { EditorStatus } from "../editor/EditorStatus";
import { FileActions, FileTab, TAB, TabRow } from "../editor/FileTabs";
import { FormattedFile, type Formatting, flipFormatted, useFormatting } from "../editor/FormattedFile";
import { PlainFile } from "../editor/PlainFile";
import { COMMAND_MARK, type EditorCommand, LINE_MARK, THING_MARK } from "../editor/paletteItems";
import { TitleBar } from "../editor/TitleBar";
import { B_NOTE, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { AskPanel } from "./ask/AskPanel";
import { AskTab } from "./ask/AskTab";
import { AssistedFile } from "./ask/AssistedFile";
import { ChatTools } from "./ask/ChatTools";
import { type CodeAsk, useCodeAsk } from "./ask/useCodeAsk";
import { CodePalette } from "./CodePalette";
import { type Cursor, MarkList, useWrap } from "./CodeParts";
import { FilesPanel, PanelTitle, SearchPanel } from "./CodeSide";
import { SymbolPanel } from "./CodeSymbol";
import { besideRoute, closedRoute, codeRoute, fileRoute, go, REGEX_ON } from "./codeLinks";
import { stepCodeSize, themed } from "./EditorTheme";
import { isPythonPage, type Pane, useOpenFunctions, usePane, withBuckets } from "./useEditorPanes";

const CM_OUTLINE = [
  "aa-cm-outline tw:m-0 tw:p-0 tw:list-none tw:text-[.82rem] tw:[&_button]:flex tw:[&_button]:w-full",
  "tw:[&_button]:items-center tw:[&_button]:gap-2 tw:[&_button]:py-[5px] tw:[&_button]:px-2",
  "tw:[&_button]:border-0 tw:[&_button]:rounded-md tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:inherit] tw:[&_button]:text-left",
  "tw:[&_button]:cursor-pointer tw:[&_button:hover]:bg-paper-2",
].join(" ");
const CM_OUTLINE_KIND = [
  "aa-cm-outline-kind tw:flex-none tw:min-w-[5.6em] tw:text-muted tw:text-[.68rem]",
  "tw:[:where(&).aa-cm-outline-class]:[color:var(--code-type)]",
].join(" ");
const CM_OUTLINE_NAME =
  "aa-cm-outline-name tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:font-mono";
const CODE_EDITOR = [
  "aa-code-editor tw:fixed tw:inset-0 tw:z-60 tw:[&.aa-in-tab]:z-4 tw:[&.aa-in-tab]:top-[39px] tw:grid tw:grid-rows-[auto_minmax(0,1fr)_auto] tw:bg-page",
  "tw:text-ink tw:[outline:none] tw:[&_kbd]:py-0 tw:[&_kbd]:px-[5px] tw:[&_kbd]:border",
  "tw:[&_kbd]:border-line-2 tw:[&:is(html_*)_kbd]:rounded-sm tw:[&_kbd]:text-muted",
  "tw:[&_kbd]:[font:11px_var(--sans)] tw:[&_button:focus-visible]:[outline:1px_solid_var(--accent)]!",
  "tw:[&_button:focus-visible]:outline-offset-[-1px]!",
].join(" ");
const CE_START = [
  "aa-ce-start tw:grid tw:flex-1 tw:content-center tw:justify-items-center tw:gap-3 tw:p-8 tw:text-center tw:bg-surface",
  "tw:[&_h2]:m-0 tw:[&_h2]:[font:400_1.5rem_var(--sans)] tw:[&_p]:m-0 tw:[&_p]:max-w-[48ch] tw:[&_p]:text-muted",
  "tw:[&_dl]:grid tw:[&_dl]:grid-cols-[auto_auto] tw:[&_dl]:gap-x-5 tw:[&_dl]:gap-y-2.5 tw:[&_dl]:mt-3 tw:[&_dl]:mb-0",
  "tw:[&_dt]:text-right tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:text-left tw:[&_dl]:[font:13px_var(--sans)]",
].join(" ");
const CE_START_GO = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:mt-1 tw:h-[30px] tw:px-3.5 tw:border-0 tw:rounded-sm tw:bg-accent",
  "tw:text-surface tw:[font:13px_var(--sans)] tw:cursor-pointer",
].join(" ");
const CE_BODY = "aa-ce-body tw:flex tw:min-w-0 tw:min-h-0";
const CE_SIDE = [
  "aa-ce-side tw:relative tw:flex tw:flex-none tw:max-w-[50vw] tw:min-h-0 tw:border-r tw:border-r-line tw:bg-paper",
].join(" ");
const CE_SIDE_BODY = [
  "aa-ce-side-body tw:flex tw:flex-1 tw:flex-col tw:min-w-0 tw:overflow-auto tw:[scrollbar-width:thin]",
].join(" ");
const CE_PADDED = "tw:flex tw:flex-col tw:gap-2 tw:pt-0 tw:px-3 tw:pb-3";
const CE_PANES = "aa-ce-panes tw:flex tw:flex-1 tw:min-w-0 tw:min-h-0";
const CE_PANE = [
  "aa-ce-pane tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:[flex:1_1_0]",
  "tw:min-w-0 tw:bg-surface",
].join(" ");
const CE_CHAT = [
  "tw:h-full tw:pl-3 tw:pr-2 tw:border-0 tw:[background:none] tw:[color:inherit] tw:cursor-pointer",
  "tw:[font:inherit]",
].join(" ");
const CE_BESIDE = "aa-ce-beside tw:border-l tw:border-l-line";

const ESCAPE = "Escape";
const GO_TO_KEY = "p";
const ASK_KEY = "k";
const PANEL_KEY = "i";
const FIRST_CURSOR: Cursor = { line: 1, column: 1 };

const COMMANDS_KEY = "F1";
const ADD_KEY = "o";
const FIND_KEY = "f";
const SIDE_KEY = "b";
const EXPLORER_KEY = "e";
const SPLIT_KEY = "\\";
const WRAP_KEY = "KeyZ";
const NAME_PANEL = "Where a name is defined";
const NO_FILES: PageFile[] = [];
const NO_BESIDE = { beside: "", besidefn: "" };

const IN_TAB = { role: "region", "aria-label": "Code editor" } as const;
const OVER_PAGE = { role: "dialog", "aria-modal": "true" } as const;

const MOVES_NOTE = "It opens in the Code editor tab, with this function's files.";

let askingNext: string | null = null;

/** Opens the Go to box with the editor the page opens next (Ctrl P on the Code tab). */
export function goToWhenOpened(): void {
  askingNext = "";
}

/** What the Go to box starts with when the editor opens with it; null to open without. */
function takeAsking(): string | null {
  const asking = askingNext;
  askingNext = null;
  return asking;
}

function isWithCtrl(event: KeyboardEvent, key: string, isShifted = false): boolean {
  return (event.ctrlKey || event.metaKey) && event.shiftKey === isShifted && event.key.toLowerCase() === key;
}

function OutlineList({ items, onLine }: { items: OutlineItem[]; onLine: (line: number) => void }) {
  if (!items.length) return <p class={QUIET}>Nothing is defined in this file: no functions, classes or states.</p>;
  return (
    <ul class={CM_OUTLINE} aria-label="What this file defines">
      {items.map((item) => (
        <li key={`${item.line}:${item.name}`}>
          <button type="button" style={{ paddingLeft: `${0.5 + item.depth}em` }} onClick={() => onLine(item.line)}>
            <span class={`${CM_OUTLINE_KIND} aa-cm-outline-${item.kind}`}>{item.kind}</span>
            <span class={CM_OUTLINE_NAME}>{item.name}</span>
            <span class={QUIET}>{item.line}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The chat's tab among the files' and, while it's in front, where to move it and how it looks. */
function ChatTab({ ask, isOn, onOpen }: { ask: CodeAsk; isOn: boolean; onOpen: () => void }) {
  return (
    <>
      <span class={`${TAB} aa-ce-chat${isOn ? " aa-on" : ""}`}>
        <button type="button" class={CE_CHAT} aria-current={isOn ? "true" : undefined} onClick={onOpen}>
          Ask
        </button>
      </span>
      {isOn ? (
        <span class="tw:flex tw:flex-1 tw:items-center tw:pr-2">
          <ChatTools ask={ask} />
        </span>
      ) : null}
    </>
  );
}

interface PaneProps {
  pane: Pane;
  formatting: Formatting;
  isMain: boolean;
  line: number;
  needle: string;
  ask: CodeAsk;
  onGo: (lines: CodeLines) => void;
  wrap: boolean;
  onLine: (line: number) => void;
  onName: (name: string) => void;
  /** Opens a function's code beside: one a definition runs. */
  onOpen: (of: string) => void;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
  onUnselect: () => void;
}

/** The lines of a pane's file that failed lately, by its errors' causes. */
function failingIn({ causes, file, page }: Pane): FailingLine[] {
  const text = page?.source ?? null;
  return text === null ? NONE_FAILING : failingLines(causes, file, text);
}

const NONE_FAILING: FailingLine[] = [];
const CE_CUT = "tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:min-h-0";

function hasTab(tabs: string[], of: string): boolean {
  return tabs.some((tab) => readTab(tab).of === of);
}

/** What the status line says can be done with the file. */
function paneHint(pane: Pane, isFormatted: boolean): string {
  if (isFormatted) return "laid out to read: the file itself isn't changed";
  if (pane.links.length) return "Ctrl and a click on a function opens its code";
  if (!isFunctionThing(pane.of) || !pane.page?.source) return "";
  return pane.causesError
    ? "couldn't read its errors, so no line that failed is marked"
    : "select code to ask about it";
}

/** One file of the editor: its text in Monaco with the agent in it, or why there's none. */
function FilePane({ pane, formatting, line, needle, wrap, onOpen, ...rest }: PaneProps) {
  const { of, page, file, error, marks, causes, cut } = pane;
  const text = page?.source ?? null;
  const failing = useMemo(() => failingIn(pane), [causes, file, text]);
  if (error) return <SmallTrouble class={STATUS}>{error}</SmallTrouble>;
  if (thingKind(of) === "bucket" && !file)
    return <p class={`${QUIET} tw:p-4`}>Pick one of its files at the left, or open another with Ctrl O.</p>;
  if (!page) return <p class={`${QUIET} aa-cm-wait tw:p-4`}>{`Reading ${file || `${functionLabel(of)}'s code`}…`}</p>;
  if (text === null) return <p class={B_NOTE}>{page.note ?? `${file} has no text to show.`}</p>;
  const { hasMap: map } = codeLook.value;
  const place = `${of}/${file}`;
  const look = { text, language: languageOf(file), label: file, line, needle, marks, wrap, map, place };
  const drawn = formatting.shown ? (
    <FormattedFile
      key="formatted"
      formatted={formatting.shown}
      look={look}
      onCursor={rest.onCursor}
      onViewer={rest.onViewer}
    />
  ) : isFunctionThing(of) ? (
    <AssistedFile key="assisted" name={of} file={file} look={look} failing={failing} {...rest} />
  ) : (
    <PlainFile
      key="plain"
      look={look}
      links={pane.links}
      onLine={rest.onLine}
      onOpen={onOpen}
      onCursor={rest.onCursor}
      onViewer={rest.onViewer}
    />
  );
  if (!cut) return drawn;
  return (
    <div class={CE_CUT}>
      <p class={`${QUIET} tw:m-0 tw:py-1.5 tw:px-3.5 tw:border-b tw:border-b-line`}>{cut}</p>
      {drawn}
    </div>
  );
}

interface CodeEditorProps {
  /** The function whose page it's over, '' on the editor's own page. */
  name: string;
  args: Record<string, string>;
  /** That function's package; null on the editor's own page. */
  page: CodePage | null;
  marks: LineMark[];
}

/** The tabs, by lib/codeWorkspace.ts's keys: the file in front is always one, once it's known. `isKept` keeps them for the next visit. */
function useTabs(shown: string, open: string[], isKept: boolean) {
  const [tabs, setTabs] = useState<string[]>(() => withTab(isKept ? tabsOfOpen(editorFiles(), open) : [], shown));
  useEffect(() => setTabs((before) => withTab(before, shown)), [shown]);
  useEffect(() => {
    if (isKept) keepEditorFiles(tabs);
  }, [tabs, isKept]);
  return [tabs, setTabs] as const;
}

function useLockedPage(): void {
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, []);
}

type Side = "main" | "beside";

/** What the editor knows of each of its two panes: the viewer, the file's outline and where the cursor is. */
function useViewers() {
  const viewers = useRef<Record<Side, Viewer | null>>({ main: null, beside: null });
  const [outlines, setOutlines] = useState<Record<Side, OutlineItem[]>>({ main: [], beside: [] });
  const [cursors, setCursors] = useState<Record<Side, Cursor>>({ main: FIRST_CURSOR, beside: FIRST_CURSOR });
  const keepViewer = (side: Side) => (made: Viewer | null) => {
    viewers.current[side] = made;
    setOutlines((before) => ({ ...before, [side]: made ? made.outline() : [] }));
  };
  const keepCursor = (side: Side) => (cursor: Cursor) => setCursors((before) => ({ ...before, [side]: cursor }));
  return { viewers, outlines, cursors, keepViewer, keepCursor };
}

const START_KEYS = [
  ["Go to a file", "Ctrl P"],
  ["Search everything open", "Ctrl Shift F"],
  ["Show all commands", "Ctrl Shift P"],
];

/** The editor's own page with nothing open. */
function Start({ onAdd }: { onAdd: () => void }) {
  return (
    <div class={CE_START}>
      <h2>Read your code together</h2>
      <p>
        Open Lambda functions, state machines' definitions and S3 files side by side, and search all of them at once.
        Nothing here can change them.
      </p>
      <button type="button" class={CE_START_GO} onClick={onAdd}>
        Open something
      </button>
      <dl>
        <dt>Open something</dt>
        <dd>
          <kbd>Ctrl O</kbd>
        </dd>
        {START_KEYS.map(([label, keys]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>
              <kbd>{keys}</kbd>
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

/** The editor: `page`'s file, or one of another function the address names, and beside=. */
export function CodeEditor({ name, args, page, marks }: CodeEditorProps) {
  const functions = functionsOpen(name, args);
  const read = useOpenFunctions(functions, page ? { of: name, page, error: "", marks } : null);
  const isOwnTab = name === NO_FUNCTION;
  const mainOf = shownFunction(name, args);
  const besideOf = besideFunction(name, args);
  const main = usePane(mainOf, args.file ?? "", read, mainOf === name ? page : null);
  const beside = usePane(besideOf, args.beside ?? "", read);
  const isTwo = besideOf !== "" && besideOf !== mainOf;
  const isNamed = functions.length > 1;

  const [tabs, setTabs] = useTabs(tabKey(main), functions, isOwnTab);
  const open = withBuckets(read, [...tabs, tabKey(main), tabKey(beside)].filter(Boolean));
  const [panel, setPanel] = useState<SidePanel>("files");
  const [asking, setAsking] = useState<string | null>(() => takeAsking() ?? (functions.length ? null : THING_MARK));
  const [besideLine, setBesideLine] = useState(0);
  const [side, setSide] = useState<Side>("main");
  const isDrawn = useRef(false);
  const [wrap, flipWrap] = useWrap();
  const [isAskOpen, setAskOpen] = useState(false);
  const { viewers, outlines, cursors, keepViewer, keepCursor } = useViewers();
  const frame = useRef<HTMLDivElement>(null);

  const focusedSide: Side = besideOf ? side : "main";
  const focused = focusedSide === "beside" ? beside : main;
  const cursor = cursors[focusedSide];
  const isAsked = (pane: Pane) => isAskOpen && isFunctionThing(pane.of);
  const mainFormatting = useFormatting(main.file, main.page?.source ?? null, isAsked(main));
  const besideFormatting = useFormatting(beside.file, beside.page?.source ?? null, isAsked(beside));
  const formatting = focusedSide === "beside" ? besideFormatting : mainFormatting;
  const shownText = formatting.shown?.text ?? focused.page?.source ?? "";
  const cursorLine = formatting.shown ? fileLine(formatting.shown, cursor.line) : cursor.line;
  const atCursor = { file: focused.file, first: cursorLine, last: cursorLine };
  const isBesideAsked = isTwo && focusedSide === "beside";
  const askSetup = (pane: Pane, isUsed: boolean, isShown: boolean) => ({
    name: isFunctionThing(pane.of) ? pane.of : NO_FUNCTION,
    file: pane.file,
    files: pane.page?.files ?? NO_FILES,
    here: { ...atCursor, file: pane.file },
    isUsed: isUsed && isFunctionThing(pane.of),
    isOpen: isAskOpen && isShown && isFunctionThing(pane.of),
    setOpen: setAskOpen,
  });
  const mainAsk = useCodeAsk(askSetup(main, true, !isBesideAsked));
  const besideAsk = useCodeAsk(askSetup(beside, isTwo, isBesideAsked));
  const ask = isBesideAsked ? besideAsk : mainAsk;
  const asked = isBesideAsked ? beside : main;
  const isAskable = isFunctionThing(focused.of) && Boolean(focused.page?.source);

  const { isWhole } = codeChat.value;
  const isTab = ask.isOpen && ask.place === "tab";
  const isWholeTab = isTab && isWhole;
  const [isChatInFront, setChatInFront] = useState(true);
  const isCodeCovered = isWholeTab && isChatInFront;
  const { isSideOpen, sideWidth } = codeLook.value;
  const needle = panel === "search" && args.regex !== REGEX_ON ? (args.q ?? "") : "";
  useLockedPage();

  const close = () => go(isOwnTab ? workspaceRoute() : closedRoute(name, args));
  const toMainLine = (to: number) => go(codeRoute(name, args, { line: String(to) }));
  const toBesideLine = (to: number) => {
    setBesideLine(to);
    viewers.current.beside?.goTo(to);
  };
  const toFileLine = focusedSide === "beside" ? toBesideLine : toMainLine;
  const toLine = (to: number) => {
    if (formatting.shown) viewers.current[focusedSide]?.goTo(to);
    else toFileLine(to);
  };
  const askName = (pane: Pane) => (symbol: string) => {
    if (!isPythonPage(pane.page)) return;
    setCodeLook({ isSideOpen: true });
    go(codeRoute(name, args, { symbol, symbolfn: functionOption(name, pane.of) }));
  };
  const openFile = (of: string, file: string, line: number, isBeside: boolean) => {
    if (!file) toLine(line);
    else if (isBeside) {
      setBesideLine(line);
      go(besideRoute(name, args, of, file));
    } else go(fileRoute(name, args, of, file, line));
    if (!functions.includes(of)) bringTabs();
  };
  const openFunction = (of: string) => {
    if (!functions.includes(of)) bringTabs();
    go(besideRoute(name, args, of, ""));
  };
  const bringTabs = () => {
    if (!isOwnTab) keepEditorFiles([...new Set([...editorFiles(), ...tabs])]);
  };
  const addFunction = (of: string, isBeside: boolean) => {
    bringTabs();
    go(isBeside ? besideRoute(name, args, of, "") : fileRoute(name, args, of, ""));
  };
  const keepFunction = (of: string, file = "") => {
    bringTabs();
    if (!isOwnTab) askingNext = THING_MARK;
    if (file && !isOwnTab) keepEditorFiles(withTab(editorFiles(), tabKey({ of, file })));
    else if (file) setTabs((before) => withTab(before, tabKey({ of, file })));
    go(codeRoute(name, args, { with: withFunction(name, args, of) }));
  };
  const keepTabs = (left: { tabs: string[]; shown: string }) => {
    setTabs(left.tabs);
    if (!left.shown) return close();
    const { of, file } = readTab(left.shown);
    const emptied = functions.filter(
      (each) => thingKind(each) === "bucket" && each !== besideOf && !hasTab(left.tabs, each),
    );
    let kept = args;
    for (const each of emptied) kept = { ...kept, ...withoutFunction(name, kept, each) };
    if (left.shown !== tabKey(main)) go(fileRoute(name, kept, of, file));
    else if (emptied.length) go(codeRoute(name, kept, {}));
  };
  const showPanel = (next: SidePanel) => {
    const isShown = isSideOpen && panel === next && !args.symbol;
    setPanel(next);
    setCodeLook({ isSideOpen: !isShown });
    if (args.symbol) go(codeRoute(name, args, { symbol: "", symbolfn: "" }));
  };
  const search = () => {
    setPanel("search");
    setCodeLook({ isSideOpen: true });
    setTimeout(() => frame.current?.querySelector<HTMLInputElement>(".aa-code-search input[type='search']")?.focus());
  };

  const isShown = (lines: CodeLines) =>
    (asked.of === main.of && lines.file === main.file) || (asked.of === beside.of && lines.file === beside.file);
  const goTo = (lines: CodeLines) => {
    setChatInFront(false);
    if (asked.of === main.of && lines.file === main.file) viewers.current.main?.reveal(lines.first);
    else if (isShown(lines)) viewers.current.beside?.reveal(lines.first);
    else go(fileRoute(name, args, asked.of, lines.file, lines.first));
  };
  const unselect = () => {
    viewers.current.main?.unselect();
    viewers.current.beside?.unselect();
    ask.select(null);
    ask.dropLines();
  };
  useEffect(() => setChatInFront(true), [isTab, isWhole, ask.focusTimes, Boolean(ask.conversation.asking)]);
  useEffect(() => {
    const noted = ask.isOpen && ask.place === "code" ? ask.shownLines : null;
    if (noted && asked.file && !isShown(noted)) goTo(noted);
  }, [ask.isOpen, ask.place, ask.shownLines && placeOf(ask.shownLines)]);
  useEffect(() => {
    if (!ask.change) return;
    setCodeChat({ isWhole: false });
    const { file: changed, start } = ask.change;
    if (!isShown({ file: changed, first: start, last: start })) go(fileRoute(name, args, asked.of, changed));
  }, [ask.change]);
  useEffect(() => {
    mainAsk.select(null);
    setSide("main");
  }, [main.of, main.file]);
  useEffect(() => {
    if (!besideOf) return;
    besideAsk.select(null);
    const isOnMainLine = !isDrawn.current && Boolean(args.line);
    isDrawn.current = true;
    if (!isOnMainLine) setSide("beside");
  }, [beside.of, beside.file]);
  useEffect(() => keepCursor("main")(FIRST_CURSOR), [mainFormatting.shown === null]);
  useEffect(() => keepCursor("beside")(FIRST_CURSOR), [besideFormatting.shown === null]);
  useEffect(() => {
    setTabs((before) => tabsOfOpen(before, functions));
  }, [functions.join(",")]);

  const chat = {
    ask,
    name: asked.of,
    file: asked.file,
    source: asked.page?.source ?? "",
    onGo: goTo,
    onUnselect: unselect,
  };

  useLayoutEffect(() => {
    if (asking === null) frame.current?.focus();
  }, []);
  const onEscape = useRef(close);
  onEscape.current = () => {
    if (asking !== null) setAsking(null);
    else if (ask.change) ask.showChange(null);
    else if (ask.isOpen) ask.close();
    else if (args.symbol) go(codeRoute(name, args, { symbol: "", symbolfn: "" }));
    else if (!isOwnTab) close();
  };
  const find = () => viewers.current[focusedSide]?.find();
  const flipSide = () => setCodeLook({ isSideOpen: !codeLook.value.isSideOpen });
  const toggleAsk = () => {
    if (isAskable) ask.toggle();
  };
  const askHere = () => ask.open(ask.selected ?? (ask.isOpen ? null : atCursor));
  const split = (pane: Pane) => go(besideRoute(name, args, pane.of, pane.file));
  const onShortcut = useRef<(event: KeyboardEvent) => boolean>(() => false);
  onShortcut.current = (event) => {
    if (isWithCtrl(event, GO_TO_KEY)) setAsking("");
    else if (isWithCtrl(event, GO_TO_KEY, true) || event.key === COMMANDS_KEY) setAsking(COMMAND_MARK);
    else if (isWithCtrl(event, FIND_KEY, true)) search();
    else if (isWithCtrl(event, FIND_KEY)) find();
    else if (isWithCtrl(event, ADD_KEY)) setAsking(THING_MARK);
    else if (isWithCtrl(event, SIDE_KEY)) flipSide();
    else if (isWithCtrl(event, EXPLORER_KEY, true)) showPanel("files");
    else if (isWithCtrl(event, SPLIT_KEY) && main.file) split(main);
    else if (event.altKey && event.code === WRAP_KEY) flipWrap();
    else if (isWithCtrl(event, PANEL_KEY)) toggleAsk();
    else if (isWithCtrl(event, ASK_KEY) && isAskable) askHere();
    else return false;
    return true;
  };
  useLayoutEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!onShortcut.current(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", shortcut, true);
    return () => document.removeEventListener("keydown", shortcut, true);
  }, []);
  useLayoutEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key === ESCAPE && !event.defaultPrevented) onEscape.current();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, []);

  const commands: EditorCommand[] = [
    { label: "Open something: a function, state machine or S3 file", keys: "Ctrl O", run: () => setAsking(THING_MARK) },
    { label: "Go to a file", keys: "Ctrl P", run: () => setAsking("") },
    { label: "Search everything open", keys: "Ctrl Shift F", run: search },
    { label: "Find in this file", keys: "Ctrl F", run: find },
    ...(isAskable ? [{ label: "Ask the agent", keys: "Ctrl I", run: ask.toggle }] : []),
    { label: "Show or hide the side panel", keys: "Ctrl B", run: flipSide },
    { label: "Wrap long lines, or stop", keys: "Alt Z", run: flipWrap },
    ...(formatting.isOffered && !formatting.whyNot
      ? [{ label: "Format this JSON, or show it as it is", run: flipFormatted }]
      : []),
    { label: "Show or hide the map of the file", run: () => setCodeLook({ hasMap: !codeLook.value.hasMap }) },
    { label: "Bigger code", run: () => stepCodeSize(1) },
    { label: "Smaller code", run: () => stepCodeSize(-1) },
    ...(main.file ? [{ label: "Split: open this file beside", keys: "Ctrl \\", run: () => split(main) }] : []),
    { label: "Close the other tabs", run: () => setTabs(withTab([], tabKey(main))) },
    { label: "Close the file beside", run: () => go(codeRoute(name, args, NO_BESIDE)) },
    isOwnTab ? { label: "Close everything open", run: close } : { label: "Close the editor", keys: "Esc", run: close },
  ];
  const look = themed();
  const width = sideWidth ?? DEFAULT_SIDE_WIDTH;
  const paneProps = (pane: Pane, at: Side) => ({
    pane,
    formatting: at === "beside" ? besideFormatting : mainFormatting,
    ask: at === "beside" && isTwo ? besideAsk : mainAsk,
    isMain: at === "main" || isTwo,
    wrap,
    needle,
    onGo: goTo,
    onName: askName(pane),
    onOpen: (of: string) => openFunction(of),
    onCursor: keepCursor(at),
    onViewer: keepViewer(at),
    onUnselect: unselect,
  });
  const actions = (pane: Pane, shown: Formatting) => (
    <FileActions
      file={pane.file}
      text={shown.shown?.text ?? pane.page?.source ?? ""}
      formatting={shown}
      onSplit={pane === main && tabKey(main) !== tabKey(beside) ? () => split(main) : null}
      onMore={() => setAsking(COMMAND_MARK)}
    />
  );
  const failing = useMemo(() => failingIn(focused).length, [focused.causes, focused.file, focused.page]);
  const takesFocus = (at: Side) => ({ onPointerDownCapture: () => setSide(at), onFocusCapture: () => setSide(at) });

  return (
    <div
      class={`${CODE_EDITOR}${isOwnTab ? " aa-in-tab" : ""}`}
      {...(isOwnTab ? IN_TAB : { ...OVER_PAGE, "aria-label": `${name}'s code` })}
      tabIndex={-1}
      ref={frame}
      {...look}
    >
      <TitleBar
        pane={focused}
        isOwnTab={isOwnTab}
        isSideOpen={isSideOpen}
        isAsking={isAskable ? ask.isOpen : null}
        onGoTo={() => setAsking("")}
        onSide={flipSide}
        onAsk={ask.toggle}
        onClose={close}
      />
      <div class={CE_BODY}>
        <ActivityBar shown={isSideOpen && !args.symbol ? panel : null} onShow={showPanel} />
        {isSideOpen ? (
          <aside
            class={CE_SIDE}
            style={{ width: `${width}px` }}
            aria-label={args.symbol ? NAME_PANEL : panelLabel(panel)}
          >
            <div class={CE_SIDE_BODY}>
              {args.symbol ? (
                <div class={`${CE_PADDED} tw:pt-3!`}>
                  <SymbolPanel name={name} of={args.symbolfn || name} args={args} closesOnEscape={false} />
                </div>
              ) : panel === "files" ? (
                <FilesPanel name={name} args={args} open={open} main={main} onAdd={() => setAsking(THING_MARK)} />
              ) : (
                <>
                  <PanelTitle title={panelLabel(panel)} />
                  <div class={CE_PADDED}>
                    {panel === "search" ? (
                      <SearchPanel name={name} args={args} open={open} />
                    ) : panel === "outline" ? (
                      <OutlineList items={focused.outline ?? outlines[focusedSide]} onLine={toLine} />
                    ) : (
                      <MarkList marks={focused.marks} onLine={toLine} />
                    )}
                  </div>
                </>
              )}
            </div>
            <PanelEdge
              label="Drag to resize the side panel"
              panelAt="left"
              width={sideWidth}
              clamp={clampSideWidth}
              onWidth={(to) => setCodeLook({ sideWidth: to })}
            />
          </aside>
        ) : null}
        {functions.length ? null : <Start onAdd={() => setAsking(THING_MARK)} />}
        <main class={functions.length ? CE_PANES : "tw:hidden"}>
          <section
            class={`${CE_PANE}${focusedSide === "main" ? "" : " aa-ce-away"}`}
            aria-label={main.file}
            {...takesFocus("main")}
          >
            <TabRow actions={isCodeCovered ? null : actions(main, mainFormatting)}>
              {tabs.map((tab) => {
                const { of, file } = readTab(tab);
                return (
                  <FileTab
                    key={tab}
                    tab={tab}
                    isNamed={isNamed}
                    isOn={tab === tabKey(main) && !isCodeCovered}
                    isWarned={filesWarned(open.find((each) => each.of === of)?.marks ?? []).has(file)}
                    href={fileRoute(name, args, of, file)}
                    onShow={() => setChatInFront(false)}
                    onClose={isOwnTab && tabs.length === 1 ? null : () => keepTabs(withoutTab(tabs, tab, tabKey(main)))}
                  />
                );
              })}
              {isWholeTab ? <ChatTab ask={ask} isOn={isCodeCovered} onOpen={() => setChatInFront(true)} /> : null}
            </TabRow>
            <div class="tw:relative tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[minmax(0,1fr)] tw:min-h-0">
              <div
                class="tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[minmax(0,1fr)] tw:min-h-0"
                inert={isCodeCovered}
              >
                <FilePane {...paneProps(main, "main")} line={Number(args.line) || 0} onLine={toMainLine} />
              </div>
              {isCodeCovered ? <div class="tw:absolute tw:inset-0 tw:z-3">{<AskTab {...chat} />}</div> : null}
            </div>
          </section>
          {besideOf ? (
            <section
              class={`${CE_PANE} ${CE_BESIDE}${focusedSide === "beside" ? "" : " aa-ce-away"}`}
              aria-label={`${beside.file}, beside`}
              {...takesFocus("beside")}
            >
              <TabRow actions={actions(beside, besideFormatting)}>
                <FileTab
                  tab={tabKey(beside)}
                  isNamed={isNamed}
                  isOn
                  href={fileRoute(name, { ...args, ...NO_BESIDE }, besideOf, beside.file)}
                  where=" beside"
                  onClose={() => go(codeRoute(name, args, NO_BESIDE))}
                />
              </TabRow>
              <FilePane {...paneProps(beside, "beside")} line={besideLine} onLine={setBesideLine} />
            </section>
          ) : null}
          {isTab && !isWhole ? (
            <section class={`${CE_PANE} ${CE_BESIDE}`} aria-label="The chat, beside">
              <TabRow>
                <ChatTab ask={ask} isOn onOpen={() => undefined} />
              </TabRow>
              <AskTab {...chat} />
            </section>
          ) : null}
          {ask.isOpen && ask.place === "side" ? <AskPanel {...chat} /> : null}
        </main>
      </div>
      <EditorStatus
        file={focused.file}
        cursor={cursor}
        lines={shownText ? shownText.split("\n").length : 0}
        marks={focused.marks}
        failing={failing}
        hint={[isNamed ? `${functions.length} open` : "", paneHint(focused, formatting.shown !== null)]
          .filter(Boolean)
          .join(" · ")}
        onMarks={() => showPanel("marks")}
        onLine={() => setAsking(LINE_MARK)}
      />
      {asking === null ? null : (
        <CodePalette
          key={asking}
          start={asking}
          open={open}
          shown={focused.of}
          commands={commands}
          onOpen={openFile}
          onAdd={addFunction}
          onKeep={keepFunction}
          note={isOwnTab ? "" : MOVES_NOTE}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}

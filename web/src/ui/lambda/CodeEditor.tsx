/**
 * The code editor, in its two places: full window over a function's Code tab (editor=1 in the address), with that
 * function's code, and on its own page (CodeEditorPage), under the row of tabs, with anything readable (with=): functions'
 * code, state machines' definitions and S3 files (lib/editorThings.ts). Opening a second thing on the first moves them
 * both to the second. A tree of files each at the left, any of
 * their files as tabs, a second file beside the first (beside=), and one box for files, lines, commands and functions
 * (CodePalette: Ctrl P, Ctrl O, Ctrl Shift P). Whichever pane was last clicked is what the outline, the status line, Find and the
 * chat are about. Each file is CodeMirror, read-only (CodeView): Ctrl F finds in it, Ctrl G goes to a line, and Ctrl or
 * Cmd and a click on a Python name, or F12, shows where it's defined. Its theme and size are the reader's
 * (EditorTheme). Esc closes the box, then what the agent has open, then the name's panel, then the full-window editor; the page of its own
 * closes with its tab, so Esc never loses what's open.
 *
 * The agent is in the editor (ask/): select lines for the toolbar under them, Ctrl K to ask about them, Ctrl I for the
 * chat, which is a panel beside the code, a tab of its own or notes in the code. A conversation is about one function, so
 * with two functions side by side each pane has its own, and a definition or an S3 file has none (PlainFile).
 */

import {
  ArrowUpRight,
  Check,
  Code2,
  Columns2,
  Copy,
  Files,
  ListTree,
  type LucideIcon,
  Plus,
  Search,
  TriangleAlert,
  WrapText,
  X,
} from "lucide-preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, LineMark, PageFile } from "../../api/code";
import { useCopied } from "../../blocks/actions";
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
import { isFunctionThing, KIND_WORDS, thingKind, thingPage } from "../../lib/editorThings";
import { fileLine } from "../../lib/formatJson";
import { codeChat, codeLook, editorFiles, keepEditorFiles, openInNewTab, setCodeChat, setCodeLook } from "../../state";
import { PanelEdge } from "../agent/PanelEdge";
import { AgentMark } from "../agent/parts";
import { FormatButton, FormattedFile, type Formatting, flipFormatted, useFormatting } from "../editor/FormattedFile";
import { PlainFile } from "../editor/PlainFile";
import { COMMAND_MARK, type EditorCommand, THING_MARK } from "../editor/paletteItems";
import { Icon } from "../Icon";
import { B_NOTE, PILL, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { FileIcon } from "../s3/FileIcon";
import { AskPanel } from "./ask/AskPanel";
import { AskTab } from "./ask/AskTab";
import { AssistedFile } from "./ask/AssistedFile";
import { ChatTools } from "./ask/ChatTools";
import { type CodeAsk, useCodeAsk } from "./ask/useCodeAsk";
import { fileIconKind } from "./CodeFiles";
import { CodePalette } from "./CodePalette";
import { type Cursor, MarkList, StatusLine, useWrap } from "./CodeParts";
import { FilesPanel, SearchPanel } from "./CodeSide";
import { SymbolPanel } from "./CodeSymbol";
import { besideRoute, closedRoute, codeRoute, fileRoute, go, REGEX_ON } from "./codeLinks";
import { stepCodeSize, ThemeMenu, themed } from "./EditorTheme";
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
  "tw:[&_kbd]:[font:.7rem_var(--mono)] tw:motion-reduce:[&_.cm-scroller]:[scroll-behavior:auto]",
].join(" ");
const CE_HEAD = [
  "aa-ce-head tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(200px,380px)_minmax(0,1fr)] tw:items-center tw:gap-3",
  "tw:h-11 tw:pr-2.5 tw:pl-3.5 tw:border-b",
  "tw:border-b-line tw:bg-paper tw:[&_kbd]:py-0 tw:[&_kbd]:px-[5px] tw:[&_kbd]:border",
  "tw:[&_kbd]:border-line-2 tw:[&:is(html_*)_kbd]:rounded-sm tw:[&_kbd]:text-muted",
  "tw:[&_kbd]:[font:.7rem_var(--mono)]",
].join(" ");
const CE_GOTO = [
  "aa-ce-goto tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:whitespace-nowrap tw:hover:border-accent",
  "tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-muted tw:[font:.82rem_var(--sans)] tw:cursor-pointer tw:[&_kbd]:ml-auto",
].join(" ");
const CE_TOOLS = "aa-ce-tools tw:flex tw:items-center tw:justify-end tw:gap-1";
const CE_TOOL = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:py-1 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-ink tw:[font:.8rem_var(--sans)] tw:cursor-pointer tw:hover:bg-paper-2 tw:aria-pressed:bg-accent-soft",
  "tw:aria-pressed:border-accent tw:aria-pressed:text-accent-deep",
].join(" ");
const CE_ICON_TOOL = [
  "tw:inline-grid tw:flex-none tw:place-items-center tw:w-8 tw:h-8 tw:p-0 tw:border-0 tw:rounded-lg tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink tw:aria-pressed:bg-accent-soft",
  "tw:aria-pressed:text-accent-deep tw:aria-expanded:bg-paper-2 tw:aria-expanded:text-ink",
].join(" ");
const CE_WHO = "aa-ce-who tw:flex tw:items-center tw:gap-2.5 tw:min-w-0 tw:whitespace-nowrap";
const CE_WHO_NAME = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:min-w-0 tw:text-ink tw:no-underline tw:hover:underline",
  "tw:[&_strong]:overflow-hidden tw:[&_strong]:text-ellipsis",
].join(" ");
const CE_START = [
  "aa-ce-start tw:grid tw:flex-1 tw:content-center tw:justify-items-center tw:gap-3 tw:p-8 tw:text-center tw:bg-surface",
  "tw:[&_h2]:m-0 tw:[&_h2]:[font:600_1.25rem_var(--sans)] tw:[&_p]:m-0 tw:[&_p]:max-w-[44ch] tw:[&_p]:text-muted",
].join(" ");
const CE_START_GO = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:mt-1 tw:py-2 tw:px-4 tw:border-0 tw:rounded-lg tw:bg-accent",
  "tw:text-surface tw:[font:600_.88rem_var(--sans)] tw:cursor-pointer",
].join(" ");
const CE_BODY = "aa-ce-body tw:flex tw:min-w-0 tw:min-h-0";
const CE_RAIL = [
  "aa-ce-rail tw:flex tw:flex-none tw:w-12 tw:flex-col tw:items-center tw:gap-1 tw:py-2 tw:px-0 tw:border-r tw:border-r-line",
  "tw:bg-paper tw:[&_button]:flex tw:[&_button]:items-center tw:[&_button]:justify-center",
  "tw:[&_button]:w-9 tw:[&_button]:h-9 tw:[&_button]:border-0 tw:[&:is(html_*)_button]:rounded-lg",
  "tw:[&_button]:[background:none] tw:[&_button]:text-muted tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:bg-paper-2 tw:[&_button:hover]:text-ink",
  "tw:[&:is(html_*)_button[aria-pressed='true']]:bg-accent-soft",
  "tw:[&:is(html_*)_button[aria-pressed='true']]:text-accent-deep",
].join(" ");
const CE_SIDE = [
  "aa-ce-side tw:relative tw:flex tw:flex-none tw:max-w-[50vw] tw:min-h-0 tw:border-r tw:border-r-line tw:bg-paper",
].join(" ");
const CE_SIDE_BODY = [
  "aa-ce-side-body tw:flex tw:flex-1 tw:flex-col tw:gap-2 tw:min-w-0 tw:py-2.5 tw:px-2 tw:overflow-auto",
  "tw:[scrollbar-width:thin]",
].join(" ");
const CE_PANES = "aa-ce-panes tw:flex tw:flex-1 tw:min-w-0 tw:min-h-0";
const CE_PANE = [
  "aa-ce-pane tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:[flex:1_1_0]",
  "tw:min-w-0 tw:bg-surface",
].join(" ");
const CE_TABS = "aa-ce-tabs tw:flex tw:overflow-x-auto tw:border-b tw:border-b-line tw:bg-paper";
const CE_TAB = [
  "aa-ce-tab tw:inline-flex tw:flex-none tw:items-center tw:gap-0.5 tw:pr-1 tw:border-r",
  "tw:border-r-line tw:[.aa-ce-away_&.aa-on]:[box-shadow:none] tw:[&_a]:inline-flex tw:[&_a]:items-center tw:[&_a]:gap-1.5 tw:[&_a]:pt-2",
  "tw:[&_a]:pr-1.5 tw:[&_a]:pb-2 tw:[&_a]:pl-3 tw:[&_a]:text-muted tw:[&_a]:[font:.8rem_var(--mono)]",
  "tw:[&_a]:no-underline tw:[&.aa-on]:bg-surface tw:[&.aa-on]:[box-shadow:inset_0_2px_0_var(--accent)]",
  "tw:[&.aa-on_a]:text-ink tw:[&.aa-on_a]:font-semibold",
].join(" ");
const CE_TAB_ADD = [
  "aa-ce-tab-add tw:grid tw:flex-none tw:place-items-center tw:w-8 tw:p-0 tw:border-0 tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink",
].join(" ");
const CE_TAB_OF = "aa-ce-tab-of tw:text-muted tw:[font:.72rem_var(--sans)]";
const CE_CHAT = [
  "tw:py-2 tw:pl-3 tw:pr-2 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer",
  "tw:[font:.82rem_var(--sans)] tw:[.aa-on_&]:text-ink tw:[.aa-on_&]:font-semibold",
].join(" ");
const CE_TABTOOL = [
  "aa-ce-tabtool tw:inline-flex tw:items-center tw:justify-center tw:w-5.5 tw:h-5.5 tw:border-0",
  "tw:rounded-sm tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:hover:text-ink",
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
const MIDDLE_BUTTON = 1;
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

type SidePanel = "files" | "search" | "outline" | "marks";

const PANELS: { key: SidePanel; label: string; icon: typeof Files }[] = [
  { key: "files", label: "Files", icon: Files },
  { key: "search", label: "Search", icon: Search },
  { key: "outline", label: "Outline", icon: ListTree },
  { key: "marks", label: "Lines worth a look", icon: TriangleAlert },
];

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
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
      <span class={`${CE_TAB} aa-ce-chat${isOn ? " aa-on" : ""}`}>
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

/** One file of the editor: its text in CodeMirror with the agent in it, or why there's none. */
function FilePane({ pane, formatting, line, needle, wrap, onOpen, ...rest }: PaneProps) {
  const { of, page, file, error, marks, causes, cut } = pane;
  const text = page?.source ?? null;
  const failing = useMemo(
    () => (text === null ? NONE_FAILING : failingLines(causes, file, text)),
    [causes, file, text],
  );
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

/** What the editor knows of each of its two panes: CodeMirror, the file's outline and where the cursor is. */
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

interface TabProps {
  tab: string;
  /** Whether several functions are open, so a tab says whose file it is. */
  isNamed: boolean;
  isOn: boolean;
  isWarned: boolean;
  href: string;
  onShow: () => void;
  /** Opens it beside; null when it's there already. */
  onBeside: (() => void) | null;
  /** Closes it; null for the only one of the editor's own page. */
  onClose: (() => void) | null;
}

/** A tool of the header: its icon alone, its name and keys on hover. */
function HeadTool({ icon, label, keys = "", isOn, onPress }: HeadToolProps) {
  return (
    <button
      type="button"
      class={CE_ICON_TOOL}
      aria-label={label}
      title={keys ? `${label} (${keys})` : label}
      aria-pressed={isOn}
      onClick={onPress}
    >
      <Icon of={icon} alone size={16} />
    </button>
  );
}

interface HeadToolProps {
  icon: LucideIcon;
  label: string;
  keys?: string;
  isOn?: boolean;
  onPress: () => void;
}

function CopyFile({ text }: { text: string }) {
  const [isCopied, copy] = useCopied();
  return (
    <HeadTool icon={isCopied ? Check : Copy} label={isCopied ? "Copied" : "Copy file"} onPress={() => copy(text)} />
  );
}

/** Whose code is in front: on the editor's own page, its name opens the function's page in another tab. */
function Whose({ pane, isLinked }: { pane: Pane; isLinked: boolean }) {
  const about = pane.page?.function;
  const target = thingPage(pane.of, pane.file);
  const kind = KIND_WORDS[thingKind(pane.of)];
  const name = <strong title={pane.of}>{functionLabel(pane.of) || "Code editor"}</strong>;
  return (
    <span class={CE_WHO}>
      {pane.of ? <img src={`static/icons/${kind.icon}.svg`} alt="" width={17} height={17} /> : <Icon of={Code2} />}
      {isLinked && pane.of ? (
        <a
          class={CE_WHO_NAME}
          href={target}
          title="Open its own page in another tab"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            openInNewTab(target);
          }}
        >
          {name}
          <Icon of={ArrowUpRight} alone size={13} />
        </a>
      ) : (
        <span class={CE_WHO_NAME}>{name}</span>
      )}
      <span class={QUIET}>{about?.runtime ?? about?.package_type}</span>
      <span class={PILL}>Read-only</span>
    </span>
  );
}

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
        <Icon of={Plus} />
        Open something
      </button>
      <p class={QUIET}>
        <kbd>Ctrl O</kbd> from anywhere in the editor does the same
      </p>
    </div>
  );
}

function FileTab({ tab, isNamed, isOn, isWarned, href, onShow, onBeside, onClose }: TabProps) {
  const { of, file } = readTab(tab);
  const label = isNamed ? `${baseName(file)} of ${functionLabel(of)}` : baseName(file);
  return (
    <span
      class={`${CE_TAB}${isOn ? " aa-on" : ""}`}
      onAuxClick={(event) => {
        if (event.button !== MIDDLE_BUTTON) return;
        event.preventDefault();
        onClose?.();
      }}
    >
      <a role="tab" aria-selected={isOn} href={href} title={isNamed ? `${of}: ${file}` : file} onClick={onShow}>
        <FileIcon kind={fileIconKind(file)} size={14} />
        {baseName(file)}
        {isNamed ? <span class={CE_TAB_OF}>{functionLabel(of)}</span> : null}
        {isWarned ? (
          <span class="aa-code-warned tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-warn" />
        ) : null}
      </a>
      {onBeside ? (
        <button
          type="button"
          class={CE_TABTOOL}
          aria-label={`Open ${label} beside`}
          title="Open beside"
          onClick={onBeside}
        >
          <Icon of={Columns2} alone size={13} />
        </button>
      ) : null}
      {onClose ? (
        <button type="button" class={CE_TABTOOL} aria-label={`Close ${label}`} onClick={onClose}>
          <Icon of={X} alone size={13} />
        </button>
      ) : null}
    </span>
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
    setSide("beside");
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
  const onShortcut = useRef<(event: KeyboardEvent) => boolean>(() => false);
  onShortcut.current = (event) => {
    if (isWithCtrl(event, GO_TO_KEY)) setAsking("");
    else if (isWithCtrl(event, GO_TO_KEY, true) || event.key === COMMANDS_KEY) setAsking(COMMAND_MARK);
    else if (isWithCtrl(event, FIND_KEY, true)) search();
    else if (isWithCtrl(event, FIND_KEY)) find();
    else if (isWithCtrl(event, ADD_KEY)) setAsking(THING_MARK);
    else if (isWithCtrl(event, SIDE_KEY)) flipSide();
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
    { label: "Wrap long lines, or stop", run: flipWrap },
    ...(formatting.isOffered && !formatting.whyNot
      ? [{ label: "Format this JSON, or show it as it is", run: flipFormatted }]
      : []),
    { label: "Show or hide the map of the file", run: () => setCodeLook({ hasMap: !codeLook.value.hasMap }) },
    { label: "Bigger code", run: () => stepCodeSize(1) },
    { label: "Smaller code", run: () => stepCodeSize(-1) },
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
  const takesFocus = (at: Side) => ({ onPointerDownCapture: () => setSide(at), onFocusCapture: () => setSide(at) });

  return (
    <div
      class={`${CODE_EDITOR}${isOwnTab ? " aa-in-tab" : ""}`}
      {...(isOwnTab ? IN_TAB : { ...OVER_PAGE, "aria-label": `${name}'s code` })}
      tabIndex={-1}
      ref={frame}
      {...look}
    >
      <header class={CE_HEAD}>
        <Whose pane={focused} isLinked={isOwnTab} />
        <button type="button" class={CE_GOTO} onClick={() => setAsking("")}>
          <Icon of={Search} />
          Go to file or line
          <kbd>Ctrl P</kbd>
        </button>
        <span class={CE_TOOLS}>
          {isAskable ? (
            <button type="button" class={CE_TOOL} aria-pressed={ask.isOpen} onClick={ask.toggle}>
              <AgentMark size={18} />
              Ask <kbd>Ctrl I</kbd>
            </button>
          ) : null}
          <HeadTool icon={Search} label="Find" keys="Ctrl F" onPress={find} />
          <HeadTool icon={WrapText} label="Wrap" isOn={wrap} onPress={flipWrap} />
          <FormatButton formatting={formatting} class={CE_ICON_TOOL} iconOnly />
          <ThemeMenu class={CE_ICON_TOOL} iconOnly />
          {shownText ? <CopyFile text={shownText} /> : null}
          {isOwnTab ? null : (
            <button type="button" class={CE_TOOL} onClick={close}>
              <Icon of={X} />
              Close <kbd>Esc</kbd>
            </button>
          )}
        </span>
      </header>
      <div class={CE_BODY}>
        <nav class={CE_RAIL} aria-label="Side panels">
          {PANELS.map((each) => (
            <button
              key={each.key}
              type="button"
              aria-label={each.label}
              title={each.label}
              aria-pressed={isSideOpen && panel === each.key && !args.symbol}
              onClick={() => showPanel(each.key)}
            >
              <Icon of={each.icon} alone size={18} />
            </button>
          ))}
        </nav>
        {isSideOpen ? (
          <aside class={CE_SIDE} style={{ width: `${width}px` }} aria-label={args.symbol ? NAME_PANEL : panel}>
            <div class={CE_SIDE_BODY}>
              {args.symbol ? (
                <SymbolPanel name={name} of={args.symbolfn || name} args={args} closesOnEscape={false} />
              ) : panel === "files" ? (
                <FilesPanel name={name} args={args} open={open} main={main} onAdd={() => setAsking(THING_MARK)} />
              ) : panel === "search" ? (
                <SearchPanel name={name} args={args} open={open} />
              ) : panel === "outline" ? (
                <OutlineList items={focused.outline ?? outlines[focusedSide]} onLine={toLine} />
              ) : (
                <MarkList marks={focused.marks} onLine={toLine} />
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
            <div class={CE_TABS} role="tablist" aria-label="Open files">
              {tabs.map((tab) => {
                const { of, file } = readTab(tab);
                const isWarned = filesWarned(open.find((each) => each.of === of)?.marks ?? []).has(file);
                return (
                  <FileTab
                    key={tab}
                    tab={tab}
                    isNamed={isNamed}
                    isOn={tab === tabKey(main) && !isCodeCovered}
                    isWarned={isWarned}
                    href={fileRoute(name, args, of, file)}
                    onShow={() => setChatInFront(false)}
                    onBeside={tab === tabKey(beside) ? null : () => go(besideRoute(name, args, of, file))}
                    onClose={isOwnTab && tabs.length === 1 ? null : () => keepTabs(withoutTab(tabs, tab, tabKey(main)))}
                  />
                );
              })}
              <button
                type="button"
                class={CE_TAB_ADD}
                aria-label="Open something else"
                title="Open something (Ctrl O)"
                onClick={() => setAsking(THING_MARK)}
              >
                <Icon of={Plus} alone size={15} />
              </button>
              {isWholeTab ? <ChatTab ask={ask} isOn={isCodeCovered} onOpen={() => setChatInFront(true)} /> : null}
            </div>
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
              <div class={CE_TABS}>
                <span class={`${CE_TAB} aa-on`}>
                  <a
                    href={fileRoute(name, { ...args, ...NO_BESIDE }, besideOf, beside.file)}
                    title={`Open ${beside.file} on the left`}
                  >
                    <FileIcon kind={fileIconKind(beside.file)} size={14} />
                    {baseName(beside.file)}
                    {isNamed ? <span class={CE_TAB_OF}>{functionLabel(besideOf)}</span> : null}
                  </a>
                  <button
                    type="button"
                    class={CE_TABTOOL}
                    aria-label={`Close ${baseName(beside.file)} beside`}
                    onClick={() => go(codeRoute(name, args, NO_BESIDE))}
                  >
                    <Icon of={X} alone size={13} />
                  </button>
                </span>
              </div>
              <FilePane {...paneProps(beside, "beside")} line={besideLine} onLine={setBesideLine} />
            </section>
          ) : null}
          {isTab && !isWhole ? (
            <section class={`${CE_PANE} ${CE_BESIDE}`} aria-label="The chat, beside">
              <div class={CE_TABS}>
                <ChatTab ask={ask} isOn onOpen={() => undefined} />
              </div>
              <AskTab {...chat} />
            </section>
          ) : null}
          {ask.isOpen && ask.place === "side" ? <AskPanel {...chat} /> : null}
        </main>
      </div>
      <StatusLine
        language={languageOf(focused.file)}
        cursor={cursor}
        lines={shownText ? shownText.split("\n").length : 0}
        marks={focused.marks}
        more={[isNamed ? `${functions.length} open` : "", paneHint(focused, formatting.shown !== null)]
          .filter(Boolean)
          .join(" · ")}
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

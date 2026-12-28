/**
 * The Code tab's full-window editor (editor=1 in the address), over the function's page: its files, the file's
 * outline or its marked lines on the left, the files opened as tabs, a second file beside the first (beside=), and a
 * Go to box (Ctrl P: a file by part of its name, 'parse.py:12' for a line, ':40' for a line of the file shown; Ctrl
 * Enter opens it beside). Each file is CodeMirror, read-only (CodeView): Ctrl F finds in it, Ctrl G goes to a line, and
 * Ctrl or Cmd and a click on a Python name, or F12, shows where it's defined. Esc closes the Go to box, then the name's
 * panel, then the editor. The server downloaded the package once; the only read besides is the last 24 hours of errors,
 * to mark the lines that failed.
 *
 * The agent is in the editor (ask/): select lines for the toolbar under them, Ctrl K to ask about them, Ctrl I for the
 * chat, which is a panel beside the code, a tab of its own or notes in the code. Esc closes it first.
 */

import { Code2, Columns2, Files, FileText, ListTree, Search, TriangleAlert, WrapText, X } from "lucide-preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, LineMark, PageFile } from "../../api/code";
import type { ErrorsPage } from "../../api/errors";
import { CopyButton } from "../../blocks/actions";
import type { Viewer } from "../../code/editor";
import type { OutlineItem } from "../../code/outline";
import { type CodeLines, type FailingLine, failingLines, placeOf } from "../../lib/codeAsk";
import { filesWarned, findFiles, marksIn, readGoTo, withoutTab, withTab } from "../../lib/codeEditor";
import { languageOf } from "../../lib/codeTree";
import { codeChat, setCodeChat } from "../../state";
import { AgentMark } from "../agent/parts";
import { Icon } from "../Icon";
import { B_NOTE, PILL, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";
import { AskPanel } from "./ask/AskPanel";
import { AskTab } from "./ask/AskTab";
import { AssistedFile } from "./ask/AssistedFile";
import { ChatTools } from "./ask/ChatTools";
import { type CodeAsk, useCodeAsk } from "./ask/useCodeAsk";
import { FileTree } from "./CodeFiles";
import { type Cursor, MarkList, StatusLine, useWrap } from "./CodeParts";
import { SymbolPanel } from "./CodeSymbol";
import { codeAddress, codeRoute, errorsAddress, go } from "./codeLinks";

const GOTO = [
  "aa-goto tw:absolute tw:top-14 tw:left-[50%] tw:z-2 tw:w-[min(600px,calc(100%_-_32px))]",
  "tw:[transform:translateX(-50%)] tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface",
  "tw:[box-shadow:0_18px_50px_rgb(0_0_0_/_18%)] tw:overflow-hidden",
].join(" ");
const GOTO_BOX = [
  "aa-goto-box tw:flex tw:items-center tw:gap-2 tw:py-2.5 tw:px-3 tw:border-b tw:border-b-line",
  "tw:text-muted tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0",
  "tw:[&_input]:[outline:none] tw:[&_input]:[background:none] tw:[&_input]:text-ink",
  "tw:[&_input]:[font:.9rem_var(--mono)]",
].join(" ");
const GOTO_LIST = [
  "aa-goto-list tw:max-h-[50vh] tw:m-0 tw:p-1.5 tw:overflow-auto tw:list-none tw:[&_button]:flex",
  "tw:[&_button]:w-full tw:[&_button]:items-center tw:[&_button]:gap-2 tw:[&_button]:py-[7px]",
  "tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:rounded-lg tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:.84rem_var(--sans)] tw:[&_button]:text-left",
  "tw:[&_button]:cursor-pointer tw:[&_li.aa-on_button]:bg-accent-soft",
  "tw:[&_button:hover]:bg-accent-soft",
].join(" ");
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
  "aa-code-editor tw:fixed tw:inset-0 tw:z-60 tw:grid tw:grid-rows-[auto_minmax(0,1fr)_auto] tw:bg-page",
  "tw:text-ink tw:[outline:none] tw:[&_kbd]:py-0 tw:[&_kbd]:px-[5px] tw:[&_kbd]:border",
  "tw:[&_kbd]:border-line-2 tw:[&:is(html_*)_kbd]:rounded-sm tw:[&_kbd]:text-muted",
  "tw:[&_kbd]:[font:.7rem_var(--mono)] tw:motion-reduce:[&_.cm-scroller]:[scroll-behavior:auto]",
].join(" ");
const CE_HEAD = [
  "aa-ce-head tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_12px] tw:py-2 tw:px-3.5 tw:border-b",
  "tw:border-b-line tw:bg-paper tw:[&_kbd]:py-0 tw:[&_kbd]:px-[5px] tw:[&_kbd]:border",
  "tw:[&_kbd]:border-line-2 tw:[&:is(html_*)_kbd]:rounded-sm tw:[&_kbd]:text-muted",
  "tw:[&_kbd]:[font:.7rem_var(--mono)]",
].join(" ");
const CE_GOTO = [
  "aa-ce-goto tw:inline-flex tw:items-center tw:gap-2 tw:min-w-[min(320px,100%)]",
  "tw:[margin-inline:auto] tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-muted tw:[font:.82rem_var(--sans)] tw:cursor-pointer tw:[&_kbd]:ml-auto",
].join(" ");
const CE_TOOLS = [
  "aa-ce-tools tw:inline-flex tw:flex-wrap tw:gap-1.5 tw:[&_>_button]:inline-flex",
  "tw:[&_>_button]:items-center tw:[&_>_button]:gap-1 tw:[&_>_button]:py-1 tw:[&_>_button]:px-2.5",
  "tw:[&_>_button]:border tw:[&_>_button]:border-line-2 tw:[&:is(html_*)_>_button]:rounded-lg",
  "tw:[&_>_button]:bg-surface tw:[&_>_button]:text-ink tw:[&_>_button]:[font:.8rem_var(--sans)]",
  "tw:[&_>_button]:cursor-pointer tw:[&_>_button[aria-pressed='true']]:bg-accent-soft",
  "tw:[&_>_button[aria-pressed='true']]:border-accent",
  "tw:[&_>_button[aria-pressed='true']]:text-accent-deep",
].join(" ");
const CE_BODY = [
  "aa-ce-body tw:grid tw:grid-cols-[48px_minmax(200px,280px)_minmax(0,1fr)] tw:min-h-0",
  "tw:[@media(max-width:860px)]:grid-cols-[44px_minmax(0,1fr)]",
  "tw:[@media(max-width:860px)]:grid-rows-[minmax(0,200px)_minmax(0,1fr)]",
].join(" ");
const CE_RAIL = [
  "aa-ce-rail tw:flex tw:flex-col tw:items-center tw:gap-1 tw:py-2 tw:px-0 tw:border-r tw:border-r-line",
  "tw:bg-paper tw:[&_button]:flex tw:[&_button]:items-center tw:[&_button]:justify-center",
  "tw:[&_button]:w-9 tw:[&_button]:h-9 tw:[&_button]:border-0 tw:[&:is(html_*)_button]:rounded-lg",
  "tw:[&_button]:[background:none] tw:[&_button]:text-muted tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:bg-paper-2 tw:[&_button:hover]:text-ink",
  "tw:[&:is(html_*)_button[aria-pressed='true']]:bg-accent-soft",
  "tw:[&:is(html_*)_button[aria-pressed='true']]:text-accent-deep",
  "tw:[@media(max-width:860px)]:[grid-row:1_/_3]",
].join(" ");
const CE_SIDE = [
  "aa-ce-side tw:flex tw:flex-col tw:gap-2 tw:min-h-0 tw:py-2.5 tw:px-2 tw:overflow-auto tw:border-r",
  "tw:border-r-line tw:bg-paper tw:[@media(max-width:860px)]:border-r-0",
  "tw:[@media(max-width:860px)]:border-b tw:[@media(max-width:860px)]:border-b-line",
].join(" ");
const CE_PANE = [
  "aa-ce-pane tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:[flex:1_1_0]",
  "tw:min-w-0 tw:bg-surface",
].join(" ");
const CE_TABS = "aa-ce-tabs tw:flex tw:overflow-x-auto tw:border-b tw:border-b-line tw:bg-paper";
const CE_TAB = [
  "aa-ce-tab tw:inline-flex tw:flex-none tw:items-center tw:gap-0.5 tw:pr-1 tw:border-r",
  "tw:border-r-line tw:[&_a]:inline-flex tw:[&_a]:items-center tw:[&_a]:gap-1.5 tw:[&_a]:pt-2",
  "tw:[&_a]:pr-1.5 tw:[&_a]:pb-2 tw:[&_a]:pl-3 tw:[&_a]:text-muted tw:[&_a]:[font:.8rem_var(--mono)]",
  "tw:[&_a]:no-underline tw:[&.aa-on]:bg-surface tw:[&.aa-on]:[box-shadow:inset_0_2px_0_var(--accent)]",
  "tw:[&.aa-on_a]:text-ink tw:[&.aa-on_a]:font-semibold",
].join(" ");
const CE_CHAT = [
  "tw:py-2 tw:pl-3 tw:pr-2 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer",
  "tw:[font:.82rem_var(--sans)] tw:[.aa-on_&]:text-ink tw:[.aa-on_&]:font-semibold",
].join(" ");
const CE_TABTOOL = [
  "aa-ce-tabtool tw:inline-flex tw:items-center tw:justify-center tw:w-5.5 tw:h-5.5 tw:border-0",
  "tw:rounded-sm tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:hover:text-ink",
].join(" ");
const CE_BESIDE = [
  "aa-ce-beside tw:border-l tw:border-l-line tw:[@media(max-width:860px)]:border-l-0",
  "tw:[@media(max-width:860px)]:border-t tw:[@media(max-width:860px)]:border-t-line",
].join(" ");

const ESCAPE = "Escape";
const GO_TO_KEY = "p";
const ASK_KEY = "k";
const PANEL_KEY = "i";
const FIRST_CURSOR: Cursor = { line: 1, column: 1 };
const PYTHON = "python";

let isAskingNext = false;

/** Opens the Go to box with the editor the page opens next (Ctrl P on the Code tab). */
export function goToWhenOpened(): void {
  isAskingNext = true;
}

function takeAsking(): boolean {
  const isAsking = isAskingNext;
  isAskingNext = false;
  return isAsking;
}

type SidePanel = "files" | "outline" | "marks";

const PANELS: { key: SidePanel; label: string; icon: typeof Files }[] = [
  { key: "files", label: "Files", icon: Files },
  { key: "outline", label: "Outline", icon: ListTree },
  { key: "marks", label: "Lines worth a look", icon: TriangleAlert },
];

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

function isWithCtrl(event: KeyboardEvent, key: string): boolean {
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === key;
}

interface GoToProps {
  files: PageFile[];
  onOpen: (file: string, line: number, beside: boolean) => void;
  onClose: () => void;
}

/** The Go to box: a file by part of its name, with :line for a line; Enter opens it, Ctrl Enter beside. */
function GoToBox({ files, onOpen, onClose }: GoToProps) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  const wanted = readGoTo(text);
  const found = useMemo(() => findFiles(files, wanted.query), [files, wanted.query]);
  const isLineOnly = !wanted.query && wanted.line > 0;
  const open = (file: string, beside: boolean) => onOpen(file, wanted.line, beside);
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((at) => Math.max(0, Math.min(found.length - 1, at + step)));
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const picked = isLineOnly ? "" : found[active]?.path;
    if (picked !== undefined) open(picked, event.ctrlKey || event.metaKey);
  };
  return (
    <div class={GOTO} role="dialog" aria-label="Go to a file or line">
      <label class={GOTO_BOX}>
        <Icon of={Search} />
        <input
          ref={input}
          type="text"
          aria-label="Go to a file, or file:line"
          placeholder="Go to a file, or parse.py:12, or :40 for a line"
          value={text}
          onInput={(event) => {
            setText(event.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={keyDown}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (!next || !event.currentTarget.closest(".aa-goto")?.contains(next)) onClose();
          }}
        />
      </label>
      <ul class={GOTO_LIST} aria-label="Files found">
        {isLineOnly ? (
          <li class="aa-on">
            <button type="button" onClick={() => open("", false)}>{`Line ${wanted.line} of the file shown`}</button>
          </li>
        ) : null}
        {isLineOnly
          ? null
          : found.map((file, index) => (
              <li key={file.path} class={index === active ? "aa-on" : ""}>
                <button
                  type="button"
                  aria-current={index === active ? "true" : undefined}
                  onClick={(event) => open(file.path, event.ctrlKey || event.metaKey)}
                >
                  <Icon of={FileText} />
                  <span class="aa-goto-name tw:font-mono">{baseName(file.path)}</span>
                  <span class={QUIET}>{file.path.includes("/") ? file.path : ""}</span>
                  {file.kind === "library" ? <span class={`${QUIET} aa-goto-kind tw:ml-auto`}>library</span> : null}
                </button>
              </li>
            ))}
        {!isLineOnly && !found.length ? (
          <li class={`${QUIET} aa-goto-none tw:py-2 tw:px-2.5`}>No file's name holds that.</li>
        ) : null}
      </ul>
      <p class={`aa-goto-help tw:m-0 tw:pt-1.5 tw:px-3.5 tw:pb-2.5 tw:[&]:text-[.74rem] ${QUIET}`}>
        Enter opens · Ctrl Enter opens beside · ↑ ↓ move · Esc closes
      </p>
    </div>
  );
}

function OutlineList({ items, onLine }: { items: OutlineItem[]; onLine: (line: number) => void }) {
  if (!items.length) return <p class={QUIET}>No functions or classes defined in this file.</p>;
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
  name: string;
  isMain: boolean;
  page: CodePage | null;
  file: string;
  error: string;
  line: number;
  marks: LineMark[];
  causes: ErrorsPage["causes"];
  ask: CodeAsk;
  onGo: (lines: CodeLines) => void;
  wrap: boolean;
  onLine: (line: number) => void;
  onName: (name: string) => void;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
  onUnselect: () => void;
}

const NONE_FAILING: FailingLine[] = [];

/** One file of the editor: its text in CodeMirror with the agent in it, or why there's none. */
function FilePane({ page, file, error, line, marks, causes, wrap, ...rest }: PaneProps) {
  const text = page?.file === file ? page.source : null;
  const failing = useMemo(
    () => (text === null ? NONE_FAILING : failingLines(causes, file, text)),
    [causes, file, text],
  );
  if (error) return <SmallTrouble class={STATUS}>{error}</SmallTrouble>;
  if (!page || page.file !== file) return <p class={`${QUIET} aa-cm-wait tw:p-4`}>{`Reading ${file}…`}</p>;
  if (text === null) return <p class={B_NOTE}>{page.note ?? `${file} has no text to show.`}</p>;
  const look = { text, language: languageOf(file), label: file, line, needle: "", marks, wrap };
  return <AssistedFile file={file} look={look} failing={failing} {...rest} />;
}

interface CodeEditorProps {
  name: string;
  args: Record<string, string>;
  page: CodePage;
  marks: LineMark[];
}

function useTabs(file: string): [string[], (tabs: string[]) => void] {
  const [tabs, setTabs] = useState<string[]>(() => withTab([], file));
  useEffect(() => setTabs((before) => withTab(before, file)), [file]);
  return [tabs, setTabs];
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

/** The full-window editor over the page, for `page`'s file and the address's beside= file. */
const NO_CAUSES: ErrorsPage["causes"] = [];

export function CodeEditor({ name, args, page, marks }: CodeEditorProps) {
  const file = page.file ?? "";
  const beside = args.beside ?? "";
  const [tabs, setTabs] = useTabs(file);
  const [panel, setPanel] = useState<SidePanel>("files");
  const [isAsking, setAsking] = useState(takeAsking);
  const [cursor, setCursor] = useState(FIRST_CURSOR);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [besideLine, setBesideLine] = useState(0);
  const [wrap, flipWrap] = useWrap();
  const viewer = useRef<Viewer | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const besideRead = useRead<CodePage>(beside ? codeAddress(name, beside) : null);
  const shownMarks = useMemo(() => marksIn(marks, file), [marks, file]);
  const besideMarks = useMemo(() => marksIn(marks, beside), [marks, beside]);
  const warned = useMemo(() => filesWarned(marks), [marks]);
  const line = Number(args.line) || 0;
  const isPython = (page.function.runtime ?? "").startsWith(PYTHON);
  const errors = useRead<ErrorsPage>(errorsAddress(name));
  const causes = errors.data?.causes ?? NO_CAUSES;
  const ask = useCodeAsk(name, file, page.files, { file, first: cursor.line, last: cursor.line });
  const { isWhole } = codeChat.value;
  const isTab = ask.isOpen && ask.place === "tab";
  const isWholeTab = isTab && isWhole;
  const [isChatInFront, setChatInFront] = useState(true);
  const isCodeCovered = isWholeTab && isChatInFront;
  useLockedPage();

  const close = () => go(codeRoute(name, args, { editor: "", beside: "", symbol: "" }));
  const toLine = (to: number) => go(codeRoute(name, args, { line: String(to) }));
  const askName = (symbol: string) => go(codeRoute(name, args, { symbol }));
  const open = (to: string, at: number, isBeside: boolean) => {
    setAsking(false);
    const lineText = at ? String(at) : "";
    if (isBeside && to) {
      setBesideLine(at);
      go(codeRoute(name, args, { beside: to }));
      return;
    }
    go(codeRoute(name, args, to ? { file: to, line: lineText, symbol: "" } : { line: lineText }));
  };
  const closeTab = (tab: string) => {
    const left = withoutTab(tabs, tab, file);
    setTabs(left.tabs);
    if (!left.shown) close();
    else if (left.shown !== file) go(codeRoute(name, args, { file: left.shown, line: "" }));
  };
  const keptViewer = (made: Viewer | null) => {
    viewer.current = made;
    setOutline(made ? made.outline() : []);
  };

  const goTo = (lines: CodeLines) => {
    setChatInFront(false);
    if (lines.file === file) viewer.current?.reveal(lines.first);
    else if (lines.file === beside) setBesideLine(lines.first);
    else go(codeRoute(name, args, { file: lines.file, line: String(lines.first), symbol: "" }));
  };
  const unselect = () => {
    viewer.current?.unselect();
    ask.select(null);
    ask.dropLines();
  };
  useEffect(() => setChatInFront(true), [isTab, isWhole, ask.focusTimes, Boolean(ask.conversation.asking)]);
  useEffect(() => {
    const noted = ask.isOpen && ask.place === "code" ? ask.shownLines?.file : undefined;
    if (noted && noted !== file && noted !== beside) goTo(ask.shownLines as CodeLines);
  }, [ask.isOpen, ask.place, ask.shownLines && placeOf(ask.shownLines)]);
  useEffect(() => {
    const changed = ask.change?.file;
    if (changed) setCodeChat({ isWhole: false });
    if (changed && changed !== file && changed !== beside) {
      go(codeRoute(name, args, { file: changed, line: "", symbol: "" }));
    }
  }, [ask.change]);
  useEffect(() => ask.select(null), [file]);

  const chat = { ask, name, file, source: page.source ?? "", onGo: goTo, onUnselect: unselect };

  useLayoutEffect(() => {
    if (!isAsking) frame.current?.focus();
  }, []);
  const onEscape = useRef(close);
  onEscape.current = () => {
    if (isAsking) setAsking(false);
    else if (ask.change) ask.showChange(null);
    else if (ask.isOpen) ask.close();
    else if (args.symbol) go(codeRoute(name, args, { symbol: "" }));
    else close();
  };
  const onShortcut = useRef<(event: KeyboardEvent) => boolean>(() => false);
  onShortcut.current = (event) => {
    if (isWithCtrl(event, GO_TO_KEY)) setAsking(true);
    else if (isWithCtrl(event, PANEL_KEY)) ask.toggle();
    else if (isWithCtrl(event, ASK_KEY) && page.source !== null) {
      const atCursor = { file, first: cursor.line, last: cursor.line };
      ask.open(ask.selected ?? (ask.isOpen ? null : atCursor));
    } else return false;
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

  return (
    <div class={CODE_EDITOR} role="dialog" aria-modal="true" aria-label={`${name}'s code`} tabIndex={-1} ref={frame}>
      <header class={CE_HEAD}>
        <Icon of={Code2} />
        <strong>{name}</strong>
        <span class={QUIET}>{page.function.runtime ?? page.function.package_type}</span>
        <span class={PILL}>Read-only</span>
        <button type="button" class={CE_GOTO} onClick={() => setAsking(true)}>
          <Icon of={Search} />
          Go to file or line
          <kbd>Ctrl P</kbd>
        </button>
        <span class={CE_TOOLS}>
          {page.source !== null ? (
            <button type="button" aria-pressed={ask.isOpen} onClick={ask.toggle}>
              <AgentMark size={18} />
              Ask <kbd>Ctrl I</kbd>
            </button>
          ) : null}
          <button type="button" onClick={() => viewer.current?.find()}>
            <Icon of={Search} />
            Find
          </button>
          <button type="button" aria-pressed={wrap} onClick={flipWrap}>
            <Icon of={WrapText} />
            Wrap
          </button>
          {page.source !== null ? <CopyButton text={page.source} label="Copy file" /> : null}
          <button type="button" onClick={close}>
            <Icon of={X} />
            Close <kbd>Esc</kbd>
          </button>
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
              aria-pressed={panel === each.key && !args.symbol}
              onClick={() => {
                setPanel(each.key);
                if (args.symbol) go(codeRoute(name, args, { symbol: "" }));
              }}
            >
              <Icon of={each.icon} alone size={18} />
            </button>
          ))}
        </nav>
        <aside class={CE_SIDE} aria-label={args.symbol ? "Where a name is defined" : panel}>
          {args.symbol ? (
            <SymbolPanel name={name} args={args} closesOnEscape={false} />
          ) : panel === "files" ? (
            <FileTree name={name} args={args} page={page} shown={file} warned={warned} />
          ) : panel === "outline" ? (
            <OutlineList items={outline} onLine={toLine} />
          ) : (
            <MarkList marks={shownMarks} onLine={toLine} />
          )}
        </aside>
        <main class="aa-ce-panes tw:flex tw:min-w-0 tw:min-h-0 tw:[@media(max-width:860px)]:flex-col">
          <section class={CE_PANE} aria-label={file}>
            <div class={CE_TABS} role="tablist" aria-label="Open files">
              {tabs.map((tab) => (
                <span key={tab} class={`${CE_TAB}${tab === file && !isCodeCovered ? " aa-on" : ""}`}>
                  <a
                    role="tab"
                    aria-selected={tab === file && !isCodeCovered}
                    href={codeRoute(name, args, { file: tab, line: "", symbol: "" })}
                    title={tab}
                    onClick={() => setChatInFront(false)}
                  >
                    {baseName(tab)}
                    {warned.has(tab) ? (
                      <span class="aa-code-warned tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-warn" />
                    ) : null}
                  </a>
                  {tab === beside ? null : (
                    <button
                      type="button"
                      class={CE_TABTOOL}
                      aria-label={`Open ${baseName(tab)} beside`}
                      title="Open beside"
                      onClick={() => go(codeRoute(name, args, { beside: tab }))}
                    >
                      <Icon of={Columns2} alone size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    class={CE_TABTOOL}
                    aria-label={`Close ${baseName(tab)}`}
                    onClick={() => closeTab(tab)}
                  >
                    <Icon of={X} alone size={13} />
                  </button>
                </span>
              ))}
              {isWholeTab ? <ChatTab ask={ask} isOn={isCodeCovered} onOpen={() => setChatInFront(true)} /> : null}
            </div>
            <div class="tw:relative tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[minmax(0,1fr)] tw:min-h-0">
              <div
                class="tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[minmax(0,1fr)] tw:min-h-0"
                inert={isCodeCovered}
              >
                <FilePane
                  name={name}
                  isMain
                  page={page}
                  file={file}
                  error=""
                  line={line}
                  marks={shownMarks}
                  causes={causes}
                  ask={ask}
                  onGo={goTo}
                  wrap={wrap}
                  onLine={toLine}
                  onName={isPython ? askName : () => undefined}
                  onCursor={setCursor}
                  onViewer={keptViewer}
                  onUnselect={unselect}
                />
              </div>
              {isCodeCovered ? <div class="tw:absolute tw:inset-0 tw:z-3">{<AskTab {...chat} />}</div> : null}
            </div>
          </section>
          {beside ? (
            <section class={`${CE_PANE} ${CE_BESIDE}`} aria-label={`${beside}, beside`}>
              <div class={CE_TABS}>
                <span class={`${CE_TAB} aa-on`}>
                  <a
                    href={codeRoute(name, args, { file: beside, beside: "", line: "" })}
                    title={`Open ${beside} on the left`}
                  >
                    {baseName(beside)}
                  </a>
                  <button
                    type="button"
                    class={CE_TABTOOL}
                    aria-label={`Close ${baseName(beside)} beside`}
                    onClick={() => go(codeRoute(name, args, { beside: "" }))}
                  >
                    <Icon of={X} alone size={13} />
                  </button>
                </span>
              </div>
              <FilePane
                name={name}
                isMain={false}
                page={besideRead.data}
                file={beside}
                error={besideRead.error}
                line={besideLine}
                marks={besideMarks}
                causes={causes}
                ask={ask}
                onGo={goTo}
                wrap={wrap}
                onLine={setBesideLine}
                onName={isPython ? askName : () => undefined}
                onCursor={() => undefined}
                onViewer={() => undefined}
                onUnselect={unselect}
              />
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
        language={languageOf(file)}
        cursor={cursor}
        lines={page.source ? page.source.split("\n").length : 0}
        marks={shownMarks}
        more={`${page.files.length.toLocaleString("en-US")} files · ${
          errors.error ? "couldn't read its errors, so no line that failed is marked" : "select code to ask about it"
        }`}
      />
      {isAsking ? <GoToBox files={page.files} onOpen={open} onClose={() => setAsking(false)} /> : null}
    </div>
  );
}

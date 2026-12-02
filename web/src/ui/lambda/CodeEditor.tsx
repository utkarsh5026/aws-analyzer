/**
 * The Code tab's full-window editor (editor=1 in the address), over the function's page: its files, the file's
 * outline or its marked lines on the left, the files opened as tabs, a second file beside the first (beside=), and a
 * Go to box (Ctrl P: a file by part of its name, 'parse.py:12' for a line, ':40' for a line of the file shown; Ctrl
 * Enter opens it beside). Each file is CodeMirror, read-only (CodeView): Ctrl F finds in it, Ctrl G goes to a line, and
 * Ctrl or Cmd and a click on a Python name, or F12, shows where it's defined. Esc closes the Go to box, then the name's
 * panel, then the editor. Nothing here asks AWS for anything: the server downloaded the package once.
 */

import { Code2, Columns2, Files, FileText, ListTree, Search, TriangleAlert, WrapText, X } from "lucide-preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, LineMark, PageFile } from "../../api/code";
import { CopyButton } from "../../blocks/actions";
import type { Viewer } from "../../code/editor";
import type { OutlineItem } from "../../code/outline";
import { filesWarned, findFiles, marksIn, readGoTo, withoutTab, withTab } from "../../lib/codeEditor";
import { languageOf } from "../../lib/codeTree";
import { Icon } from "../Icon";
import { useRead } from "../useRead";
import { FileTree } from "./CodeFiles";
import { type Cursor, MarkList, StatusLine, useWrap } from "./CodeParts";
import { SymbolPanel } from "./CodeSymbol";
import { CodeView } from "./CodeView";
import { codeAddress, codeRoute, go } from "./codeLinks";

const ESCAPE = "Escape";
const GO_TO_KEY = "p";
const FIRST_CURSOR: Cursor = { line: 1, column: 1 };
const PYTHON = "python";

let isAskingNext = false;

/** Opens the Go to box with the editor the page opens next (Ctrl P on the Code tab). */
export function askWhenOpened(): void {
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

function isGoToKey(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === GO_TO_KEY;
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
    <div class="aa-goto" role="dialog" aria-label="Go to a file or line">
      <label class="aa-goto-box">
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
      <ul class="aa-goto-list" aria-label="Files found">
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
                  <span class="aa-goto-name">{baseName(file.path)}</span>
                  <span class="aa-quiet">{file.path.includes("/") ? file.path : ""}</span>
                  {file.kind === "library" ? <span class="aa-quiet aa-goto-kind">library</span> : null}
                </button>
              </li>
            ))}
        {!isLineOnly && !found.length ? <li class="aa-quiet aa-goto-none">No file's name holds that.</li> : null}
      </ul>
      <p class="aa-goto-help aa-quiet">Enter opens · Ctrl Enter opens beside · ↑ ↓ move · Esc closes</p>
    </div>
  );
}

function OutlineList({ items, onLine }: { items: OutlineItem[]; onLine: (line: number) => void }) {
  if (!items.length) return <p class="aa-quiet">No functions or classes defined in this file.</p>;
  return (
    <ul class="aa-cm-outline" aria-label="What this file defines">
      {items.map((item) => (
        <li key={`${item.line}:${item.name}`}>
          <button type="button" style={{ paddingLeft: `${0.5 + item.depth}em` }} onClick={() => onLine(item.line)}>
            <span class={`aa-cm-outline-kind aa-cm-outline-${item.kind}`}>{item.kind}</span>
            <span class="aa-cm-outline-name">{item.name}</span>
            <span class="aa-quiet">{item.line}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface PaneProps {
  page: CodePage | null;
  file: string;
  error: string;
  line: number;
  marks: LineMark[];
  wrap: boolean;
  onLine: (line: number) => void;
  onName: (name: string) => void;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
}

/** One file of the editor: its text in CodeMirror, or why there's none. */
function FilePane({ page, file, error, line, marks, wrap, onLine, onName, onCursor, onViewer }: PaneProps) {
  if (error) return <p class="aa-status aa-bad">{error}</p>;
  if (!page || page.file !== file) return <p class="aa-quiet aa-cm-wait">{`Reading ${file}…`}</p>;
  if (page.source === null) return <p class="aa-b-note">{page.note ?? `${file} has no text to show.`}</p>;
  const look = { text: page.source, language: languageOf(file), label: file, line, needle: "", marks, wrap };
  return (
    <CodeView
      look={look}
      onLine={onLine}
      onName={onName}
      onCursor={(at, column) => onCursor({ line: at, column })}
      onViewer={onViewer}
    />
  );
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

  useLayoutEffect(() => {
    if (!isAsking) frame.current?.focus();
  }, []);
  const onEscape = useRef(close);
  onEscape.current = () => {
    if (isAsking) setAsking(false);
    else if (args.symbol) go(codeRoute(name, args, { symbol: "" }));
    else close();
  };
  useLayoutEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (isGoToKey(event)) {
        event.preventDefault();
        setAsking(true);
        return;
      }
      if (event.key === ESCAPE && !event.defaultPrevented) onEscape.current();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, []);

  return (
    <div class="aa-code-editor" role="dialog" aria-modal="true" aria-label={`${name}'s code`} tabIndex={-1} ref={frame}>
      <header class="aa-ce-head">
        <Icon of={Code2} />
        <strong>{name}</strong>
        <span class="aa-quiet">{page.function.runtime ?? page.function.package_type}</span>
        <span class="aa-pill">Read-only</span>
        <button type="button" class="aa-ce-goto" onClick={() => setAsking(true)}>
          <Icon of={Search} />
          Go to file or line
          <kbd>Ctrl P</kbd>
        </button>
        <span class="aa-ce-tools">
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
      <div class="aa-ce-body">
        <nav class="aa-ce-rail" aria-label="Side panels">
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
        <aside class="aa-ce-side" aria-label={args.symbol ? "Where a name is defined" : panel}>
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
        <main class="aa-ce-panes">
          <section class="aa-ce-pane" aria-label={file}>
            <div class="aa-ce-tabs" role="tablist" aria-label="Open files">
              {tabs.map((tab) => (
                <span key={tab} class={`aa-ce-tab${tab === file ? " aa-on" : ""}`}>
                  <a
                    role="tab"
                    aria-selected={tab === file}
                    href={codeRoute(name, args, { file: tab, line: "", symbol: "" })}
                    title={tab}
                  >
                    {baseName(tab)}
                    {warned.has(tab) ? <span class="aa-code-warned" /> : null}
                  </a>
                  {tab === beside ? null : (
                    <button
                      type="button"
                      class="aa-ce-tabtool"
                      aria-label={`Open ${baseName(tab)} beside`}
                      title="Open beside"
                      onClick={() => go(codeRoute(name, args, { beside: tab }))}
                    >
                      <Icon of={Columns2} alone size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    class="aa-ce-tabtool"
                    aria-label={`Close ${baseName(tab)}`}
                    onClick={() => closeTab(tab)}
                  >
                    <Icon of={X} alone size={13} />
                  </button>
                </span>
              ))}
            </div>
            <FilePane
              page={page}
              file={file}
              error=""
              line={line}
              marks={shownMarks}
              wrap={wrap}
              onLine={toLine}
              onName={isPython ? askName : () => undefined}
              onCursor={setCursor}
              onViewer={keptViewer}
            />
          </section>
          {beside ? (
            <section class="aa-ce-pane aa-ce-beside" aria-label={`${beside}, beside`}>
              <div class="aa-ce-tabs">
                <span class="aa-ce-tab aa-on">
                  <a
                    href={codeRoute(name, args, { file: beside, beside: "", line: "" })}
                    title={`Open ${beside} on the left`}
                  >
                    {baseName(beside)}
                  </a>
                  <button
                    type="button"
                    class="aa-ce-tabtool"
                    aria-label={`Close ${baseName(beside)} beside`}
                    onClick={() => go(codeRoute(name, args, { beside: "" }))}
                  >
                    <Icon of={X} alone size={13} />
                  </button>
                </span>
              </div>
              <FilePane
                page={besideRead.data}
                file={beside}
                error={besideRead.error}
                line={besideLine}
                marks={besideMarks}
                wrap={wrap}
                onLine={setBesideLine}
                onName={isPython ? askName : () => undefined}
                onCursor={() => undefined}
                onViewer={() => undefined}
              />
            </section>
          ) : null}
        </main>
      </div>
      <StatusLine
        language={languageOf(file)}
        cursor={cursor}
        lines={page.source ? page.source.split("\n").length : 0}
        marks={shownMarks}
        more={`${page.files.length.toLocaleString("en-US")} files · Ctrl click a name to see where it's defined`}
      />
      {isAsking ? <GoToBox files={page.files} onOpen={open} onClose={() => setAsking(false)} /> : null}
    </div>
  );
}

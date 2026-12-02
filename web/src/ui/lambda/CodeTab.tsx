/**
 * The Code tab of a Lambda function's page, drawn from its package as data (GET /api/lambda_functions/functions/
 * <name>/code, server/lambda_code.py): cards for its size and handler, the package's findings, then its files as a
 * tree beside the file picked, in a read-only CodeMirror editor (code/editor.ts, lazy-loaded: line numbers, folding,
 * Ctrl F, Ctrl G, wrapping) with the lines .../code/marks names marked: each AWS call in the gutter, and what's worth
 * fixing said under its line. A search across its own files (.../code/search, like grep -rn) lists the lines in place
 * of the tree and marks them in the file, and in a Python file Ctrl or Cmd and a click on a name, or F12, shows where
 * it's defined and used (.../code/symbol). Open in editor, or Ctrl P, shows the same files full window, with tabs, a
 * second file beside the first, an outline and a Go to box (CodeEditor). What it shows is in the address (file=,
 * line=, q=, symbol=, editor=, beside=), and the package is downloaded once by the server, so moving between files
 * reads nothing new from AWS.
 */

import { Maximize2, Search, WrapText } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, MarksPage, PageFile } from "../../api/code";
import { CopyButton } from "../../blocks/actions";
import { Cards, Findings } from "../../blocks/Shared";
import type { Card } from "../../blocks/types";
import type { Viewer } from "../../code/editor";
import { filesWarned, marksIn } from "../../lib/codeEditor";
import { languageOf } from "../../lib/codeTree";
import { LAMBDA } from "../../lib/pages";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { useRead } from "../useRead";
import { askWhenOpened, CodeEditor } from "./CodeEditor";
import { FileTree, SearchBox, SearchResults } from "./CodeFiles";
import { type Cursor, StatusLine, useWrap } from "./CodeParts";
import { SymbolBox, SymbolPanel } from "./CodeSymbol";
import { CodeView } from "./CodeView";
import { codeAddress, codeRoute, EDITOR_ON, go, marksAddress, REGEX_ON } from "./codeLinks";

const PYTHON = "python";
const GO_TO_KEY = "p";
const FIRST_CURSOR: Cursor = { line: 1, column: 1 };
const NO_MARKS: MarksPage = { marks: [], note: null };

function packageCards(page: CodePage): Card[] {
  const layers = page.function.layers.length;
  const layerText = layers ? `${layers} · ${humanSize(page.layer_size)}` : "0";
  return [
    { label: "Package (zipped)", value: humanSize(page.size), tone: "" },
    { label: "Unzipped", value: humanSize(page.unzipped), tone: page.too_big ? "warn" : "" },
    { label: "Files", value: page.files.length.toLocaleString("en-US"), tone: "" },
    { label: "Layers", value: layerText, tone: "" },
    { label: "Handler file", value: page.handler_file ?? "—", tone: page.handler_missing ? "warn" : "" },
  ];
}

interface FileViewProps {
  name: string;
  args: Record<string, string>;
  page: CodePage;
  marks: MarksPage;
}

/** The file picked, in the editor, under a bar of what to do with it and over a line of where the cursor is. */
function FileView({ name, args, page, marks }: FileViewProps) {
  const file = page.file ?? "";
  const isHandler = file === page.handler_file;
  const size = page.files.find((each: PageFile) => each.path === file)?.size;
  const cell = `ui.code('${name}', file='${file}')`;
  const language = languageOf(file);
  const isPython = (page.function.runtime ?? "").startsWith(PYTHON);
  const shownMarks = useMemo(() => marksIn(marks.marks, file), [marks, file]);
  const [wrap, flipWrap] = useWrap();
  const [cursor, setCursor] = useState(FIRST_CURSOR);
  const viewer = useRef<Viewer | null>(null);
  const needle = args.q && args.regex !== REGEX_ON ? args.q : "";
  const look = {
    text: page.source ?? "",
    language,
    label: file,
    line: Number(args.line) || 0,
    needle,
    marks: shownMarks,
    wrap,
  };
  return (
    <section class="aa-code-file" aria-label={file}>
      <header class="aa-code-filehead">
        <code>{file}</code>
        {isHandler ? <span class="aa-pill">handler</span> : null}
        {size === undefined ? null : <span class="aa-quiet">{humanSize(size)}</span>}
        <span class="aa-code-tools">
          {page.source !== null ? (
            <>
              <button type="button" class="aa-code-tool" onClick={() => viewer.current?.find()}>
                <Icon of={Search} />
                Find
              </button>
              <button type="button" class="aa-code-tool" aria-pressed={wrap} onClick={flipWrap}>
                <Icon of={WrapText} />
                Wrap
              </button>
              <CopyButton text={page.source} label="Copy file" />
            </>
          ) : null}
          <CopyButton text={cell} label="Copy as cell" />
          <a class="aa-code-open" href={codeRoute(name, args, { editor: EDITOR_ON })}>
            <Icon of={Maximize2} />
            Open in editor
          </a>
        </span>
      </header>
      {page.note ? <p class="aa-b-note">{page.note}</p> : null}
      {page.truncated ? (
        <p class="aa-quiet">{`Only the first ${humanSize(page.source_limit)} of ${file} is shown.`}</p>
      ) : null}
      {page.source !== null ? (
        <>
          <div class="aa-code-editbox">
            <CodeView
              look={look}
              onLine={(line) => go(codeRoute(name, args, { line: String(line) }))}
              onName={(symbol) => (isPython ? go(codeRoute(name, args, { symbol })) : undefined)}
              onCursor={(line, column) => setCursor({ line, column })}
              onViewer={(made) => {
                viewer.current = made;
              }}
            />
          </div>
          <StatusLine
            language={language}
            cursor={cursor}
            lines={page.source.split("\n").length}
            marks={shownMarks}
            more={isPython ? "Ctrl click a name, or F12, to see where it's defined" : ""}
          />
        </>
      ) : null}
    </section>
  );
}

function useGoToKey(name: string, args: Record<string, string>): void {
  useEffect(() => {
    if (args.editor === EDITOR_ON) return;
    const pressed = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== GO_TO_KEY) return;
      event.preventDefault();
      askWhenOpened();
      go(codeRoute(name, args, { editor: EDITOR_ON }));
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  });
}

/** The Code tab of `name`'s page; file=, line=, q=, symbol=, editor= and beside= in the address say what it shows. */
export function CodeTab({ name, args }: { name: string; args: Record<string, string> }) {
  const read = useRead<CodePage>(codeAddress(name, args.file ?? ""));
  const last = useRef<CodePage | null>(null);
  if (read.data) last.current = read.data;
  const page = read.data ?? last.current;
  const isPython = (page?.function.runtime ?? "").startsWith(PYTHON);
  const marksRead = useRead<MarksPage>(isPython ? marksAddress(name) : null);
  const marks = marksRead.data ?? NO_MARKS;
  const warned = useMemo(() => filesWarned(marks.marks), [marks]);
  useGoToKey(name, args);
  if (!page) {
    return read.error ? (
      <p class="aa-status aa-bad">{`Couldn't read ${name}'s code: ${read.error}`}</p>
    ) : (
      <p class="aa-quiet">Downloading its package from the link Lambda gives…</p>
    );
  }
  const isEditing = args.editor === EDITOR_ON && page.files.length > 0;
  const report = routeFor(LAMBDA, "code", { name, file: args.file ?? "", run: "1" });
  return (
    <div class="aa-code-tab">
      <Cards block={{ kind: "cards", items: packageCards(page) }} />
      <Findings
        block={{
          kind: "findings",
          items: page.findings,
          empty:
            "Nothing in the package stands out: the handler's file is there, no secrets files, and it's well inside Lambda's size limit.",
        }}
      />
      {page.files.length ? (
        <div class="aa-code">
          <aside class="aa-code-side" aria-label="Its files">
            <SearchBox name={name} args={args} />
            {args.q ? (
              <SearchResults name={name} args={args} />
            ) : (
              <FileTree name={name} args={args} page={page} shown={read.data?.file ?? null} warned={warned} />
            )}
          </aside>
          <div class="aa-code-main">
            {isPython ? <SymbolBox name={name} args={args} /> : null}
            {args.symbol && !isEditing ? <SymbolPanel name={name} args={args} /> : null}
            {read.error ? <p class="aa-status aa-bad">{read.error}</p> : null}
            {read.data && !isEditing ? <FileView name={name} args={args} page={read.data} marks={marks} /> : null}
            {read.reading && !read.data ? <p class="aa-quiet">Reading the file…</p> : null}
            {marks.note ? <p class="aa-quiet">{`No lines marked: ${marks.note}`}</p> : null}
          </div>
        </div>
      ) : (
        <p class="aa-b-note">{page.note ?? "The package holds no files."}</p>
      )}
      <p class="aa-quiet">
        Nothing in the package is run, and a secrets file's text is never sent. <a href={report}>See it as a report</a>
      </p>
      {isEditing ? <CodeEditor name={name} args={args} page={page} marks={marks.marks} /> : null}
    </div>
  );
}

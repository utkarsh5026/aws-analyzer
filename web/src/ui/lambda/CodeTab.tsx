/**
 * The Code tab of a Lambda function's page, drawn from its package as data (GET /api/lambda_functions/functions/
 * <name>/code, server/lambda_code.py): cards for its size and handler, the package's findings, then its files as a
 * tree beside the file picked, in a read-only CodeMirror editor (code/editor.ts, lazy-loaded: line numbers, folding,
 * Ctrl F, Ctrl G, wrapping) with the lines .../code/marks names marked: each AWS call in the gutter, and what's worth
 * fixing said under its line. A search across its own files (.../code/search, like grep -rn) lists the lines in place
 * of the tree and marks them in the file, and in a Python file Ctrl or Cmd and a click on a name, or F12, shows where
 * it's defined and used (.../code/symbol). Open in editor, or Ctrl P, shows the same files full window, with tabs, a
 * second file beside the first, other functions' code, an outline, a Go to box and the agent in the code (CodeEditor), which is also where a
 * question about lines selected here is asked (ask/useSelectionAsk). What it shows is in the address (file=,
 * line=, q=, symbol=, editor=, beside=), and the package is downloaded once by the server, so moving between files
 * reads nothing new from AWS.
 */

import { Maximize2, Plus, Search, WrapText } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodePage, MarksPage, PackageLayout, PageFile } from "../../api/code";
import { CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import type { Viewer } from "../../code/editor";
import { agentAbout } from "../../lib/agentCommands";
import { filesWarned, marksIn } from "../../lib/codeEditor";
import { languageOf } from "../../lib/codeTree";
import { actionLabel } from "../../lib/overview";
import { LAMBDA, pageForAction } from "../../lib/pages";
import { humanSize } from "../../lib/progress";
import { openedInEditor, openInCodeEditor } from "../../state";
import { FormatButton, FormattedFile, useFormatting } from "../editor/FormattedFile";
import { Icon } from "../Icon";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PILL, QUIET, STATUS } from "../look";
import { SmallTrouble, Trouble } from "../nim/Said";
import { GROW_RIGHT, Fixes as SharedFixes, VerdictPanel } from "../overview/Parts";
import { useRead } from "../useRead";
import { useSelectionAsk } from "./ask/useSelectionAsk";
import { CodeEditor, goToWhenOpened } from "./CodeEditor";
import { FileTree, SearchBox, SearchResults } from "./CodeFiles";
import { type Cursor, StatusLine, useWrap } from "./CodeParts";
import { SymbolBox, SymbolPanel } from "./CodeSymbol";
import { CodeView } from "./CodeView";
import { codeAddress, codeRoute, EDITOR_ON, go, marksAddress, REGEX_ON } from "./codeLinks";
import { ThemeMenu } from "./EditorTheme";

/** The agent's built-in command that walks through a function's code (agent/built_in_commands/lambda/). */
const EXPLAIN_CODE = "explain-code";
const CODE_FILEHEAD = [
  "aa-code-filehead tw:flex tw:flex-wrap tw:items-center tw:gap-2",
  "tw:[&_>_code]:[font:600_.9rem_var(--mono)] tw:[&_>_code]:[overflow-wrap:anywhere]",
].join(" ");
const CODE_TOOL = [
  "aa-code-tool tw:inline-flex tw:items-center tw:py-1 tw:px-2.5 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-paper tw:text-ink tw:[font:.8rem_var(--sans)] tw:no-underline tw:cursor-pointer",
  "tw:[&[aria-pressed='true']]:bg-accent-soft tw:[&[aria-pressed='true']]:border-accent",
  "tw:[&[aria-pressed='true']]:text-accent-deep",
].join(" ");
const CODE_OPEN = [
  "aa-code-open tw:inline-flex tw:items-center tw:py-1 tw:px-2.5 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-paper tw:text-ink tw:[font:.8rem_var(--sans)] tw:no-underline tw:cursor-pointer",
  "tw:[:where(.aa-code-tab)_&:is(a)]:bg-accent tw:[:where(.aa-code-tab)_&:is(a)]:border-accent",
  "tw:[:where(.aa-code-tab)_&:is(a)]:text-surface tw:[&:hover:is(a)]:bg-accent-deep",
].join(" ");
const CODE_EDITBOX = [
  "aa-code-editbox tw:h-[min(calc(100vh_-_230px),760px)] tw:min-h-[320px] tw:border tw:border-line",
  "tw:rounded-lg tw:overflow-hidden tw:bg-surface",
].join(" ");
const CODE = [
  "aa-code tw:grid tw:grid-cols-[minmax(220px,300px)_minmax(0,1fr)] tw:gap-4.5 tw:[align-items:start]",
  "tw:[@media(max-width:860px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const CODE_SIDE = [
  "aa-code-side tw:flex tw:flex-col tw:gap-2 tw:sticky tw:top-3 tw:max-h-[calc(100vh_-_140px)]",
  "tw:overflow-auto tw:[@media(max-width:860px)]:static tw:[@media(max-width:860px)]:max-h-[320px]",
].join(" ");

const PYTHON = "python";
const GO_TO_KEY = "p";
const FIRST_CURSOR: Cursor = { line: 1, column: 1 };
const NO_MARKS: MarksPage = { marks: [], note: null };
const NOTHING_OFFERED = new Set<string>();

const PART_FILL: Record<string, string> = {
  own: "tw:bg-accent",
  runtime: "tw:[background:color-mix(in_srgb,var(--warn)_55%,var(--paper-2))]",
  library: "tw:[background:color-mix(in_srgb,var(--accent)_30%,var(--paper-2))]",
  other: "tw:bg-line-2",
  secret: "tw:bg-bad",
};
const SMALLEST_SLICE = 0.6;
const PERCENT = 100;
const UNZIPPED_LIMIT = 250 * 1024 * 1024;

function packageFacts(page: CodePage): string {
  const layers = page.function.layers.length;
  const layerText = layers ? `${layers} layer${layers === 1 ? "" : "s"}, ${humanSize(page.layer_size)}` : "no layers";
  return `${humanSize(page.size)} zipped · ${humanSize(page.unzipped + page.layer_size)} unzipped of the ${humanSize(UNZIPPED_LIMIT)} Lambda allows · ${page.files.length.toLocaleString("en-US")} files · ${layerText}`;
}

function Composition({ layout, whole }: { layout: PackageLayout; whole: number }) {
  return (
    <>
      <div class="aa-code-compo tw:flex tw:h-3 tw:gap-0.5 tw:rounded-md tw:overflow-hidden tw:my-2" aria-hidden="true">
        {layout.parts.map((part, index) => (
          <i
            key={part.label}
            class={`${PART_FILL[part.kind] ?? "tw:bg-line-2"} ${GROW_RIGHT}`}
            style={{
              width: `${Math.max((part.size / (whole || 1)) * PERCENT, SMALLEST_SLICE)}%`,
              animationDelay: `${0.3 + index * 0.1}s`,
            }}
          />
        ))}
      </div>
      <ul class="aa-code-keys tw:flex tw:flex-wrap tw:gap-[6px_18px] tw:m-0 tw:p-0 tw:list-none tw:text-[.8rem] tw:text-muted">
        {layout.parts.map((part) => (
          <li key={part.label} class="tw:inline-flex tw:items-center tw:gap-1.5">
            <i class={`tw:inline-block tw:w-2.5 tw:h-2.5 tw:rounded-xs ${PART_FILL[part.kind] ?? "tw:bg-line-2"}`} />
            {part.label}
            <b class="tw:text-ink tw:font-semibold">{part.kind === "secret" ? part.note : humanSize(part.size)}</b>
            {part.note && part.kind !== "secret" ? <span>{`(${part.note})`}</span> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function PackageHead({ name, page }: { name: string; page: CodePage }) {
  const layout = page.layout;
  if (!layout) return null;
  const links = [{ label: "Explain the code", href: agentAbout(EXPLAIN_CODE, LAMBDA, name), isPrimary: false }];
  return (
    <>
      <VerdictPanel verdict={layout.verdict} links={links} />
      <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="What's in the package">
        <div class={OV_PANEL_HEAD}>
          <h2>What's in the package</h2>
          <span>{packageFacts(page)}</span>
        </div>
        <Composition layout={layout} whole={page.unzipped} />
        {page.findings.length ? (
          <div class="tw:mt-4">
            <SharedFixes
              findings={page.findings}
              passing={[]}
              empty=""
              pageFor={(action) => pageForAction(name, action)}
              labelFor={(action) => actionLabel(name, action)}
              offered={NOTHING_OFFERED}
            />
          </div>
        ) : null}
        <p class="tw:text-[.82rem] tw:text-muted tw:m-0">
          {"Handler "}
          <code class="tw:font-mono">{page.function.handler ?? "—"}</code>
          {` in ${page.handler_file ?? "no file"}`}
        </p>
      </section>
    </>
  );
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
  const formatting = useFormatting(file, page.source);
  const shownText = formatting.shown?.text ?? page.source ?? "";
  const [wrap, flipWrap] = useWrap();
  const [cursor, setCursor] = useState(FIRST_CURSOR);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const editorRoute = codeRoute(name, args, { editor: EDITOR_ON });
  const { assist, toolbar } = useSelectionAsk(viewer, file, () => go(editorRoute));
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
    <section class="aa-code-file tw:flex tw:flex-col tw:gap-2 tw:min-w-0" aria-label={file}>
      <header class={CODE_FILEHEAD}>
        <code>{file}</code>
        {isHandler ? <span class={PILL}>handler</span> : null}
        {size === undefined ? null : <span class={QUIET}>{humanSize(size)}</span>}
        <span class="aa-code-tools tw:inline-flex tw:gap-1.5 tw:ml-auto">
          {page.source !== null ? (
            <>
              <button type="button" class={CODE_TOOL} onClick={() => viewer?.find()}>
                <Icon of={Search} />
                Find
              </button>
              <button type="button" class={CODE_TOOL} aria-pressed={wrap} onClick={flipWrap}>
                <Icon of={WrapText} />
                Wrap
              </button>
              <FormatButton formatting={formatting} class={CODE_TOOL} />
              <ThemeMenu class={CODE_TOOL} />
              <CopyButton text={shownText} label="Copy file" />
            </>
          ) : null}
          <CopyButton text={cell} label="Copy as cell" />
          {Object.keys(openedInEditor()).length ? (
            <button
              type="button"
              class={CODE_TOOL}
              title="Opens it in the code editor's tab, with what's open there"
              onClick={() => openInCodeEditor({ with: name, fn: name, file })}
            >
              <Icon of={Plus} />
              Add to the code editor
            </button>
          ) : null}
          <a class={CODE_OPEN} href={editorRoute}>
            <Icon of={Maximize2} />
            Open in editor
          </a>
        </span>
      </header>
      {page.note ? <p class={B_NOTE}>{page.note}</p> : null}
      {page.truncated ? (
        <p class={QUIET}>{`Only the first ${humanSize(page.source_limit)} of ${file} is shown.`}</p>
      ) : null}
      {page.source !== null ? (
        <>
          <div class={CODE_EDITBOX}>
            {formatting.shown ? (
              <FormattedFile
                isEditor={false}
                formatted={formatting.shown}
                look={look}
                onCursor={setCursor}
                onViewer={setViewer}
              />
            ) : (
              <CodeView
                look={look}
                onLine={(line) => go(codeRoute(name, args, { line: String(line) }))}
                onName={(symbol) => (isPython ? go(codeRoute(name, args, { symbol })) : undefined)}
                onCursor={(line, column) => setCursor({ line, column })}
                onViewer={setViewer}
                assist={assist}
              />
            )}
            {formatting.shown ? null : toolbar}
          </div>
          <StatusLine
            language={language}
            cursor={cursor}
            lines={shownText.split("\n").length}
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
      goToWhenOpened();
      go(codeRoute(name, args, { editor: EDITOR_ON }));
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  });
}

/** The Code tab of `name`'s page; file=, line=, q=, symbol=, editor= and beside= in the address say what it shows. */
export function CodeTab({ name, args }: { name: string; args: Record<string, string> }) {
  const read = useRead<CodePage>(codeAddress(name, args.fn ? "" : (args.file ?? "")));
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
      <Trouble>{`Couldn't read ${name}'s code: ${read.error}`}</Trouble>
    ) : (
      <p class={QUIET}>Downloading its package from the link Lambda gives…</p>
    );
  }
  const isEditing = args.editor === EDITOR_ON && page.files.length > 0;
  return (
    <div class="aa-code-tab tw:flex tw:flex-col tw:gap-4 tw:mt-4.5 tw:[:where(&)_a]:text-accent">
      {page.layout ? (
        <PackageHead name={name} page={page} />
      ) : (
        <Findings block={{ kind: "findings", items: page.findings, empty: "" }} />
      )}
      {page.files.length ? (
        <div class={CODE}>
          <aside class={CODE_SIDE} aria-label="Its files">
            <SearchBox name={name} args={args} />
            {args.q ? (
              <SearchResults name={name} args={args} hasClear />
            ) : (
              <FileTree name={name} args={args} page={page} shown={read.data?.file ?? null} warned={warned} />
            )}
          </aside>
          <div class="aa-code-main tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0">
            {isPython ? <SymbolBox name={name} args={args} /> : null}
            {args.symbol && !isEditing ? <SymbolPanel name={name} args={args} /> : null}
            {read.error ? <SmallTrouble class={STATUS}>{read.error}</SmallTrouble> : null}
            {read.data && !isEditing ? <FileView name={name} args={args} page={read.data} marks={marks} /> : null}
            {read.reading && !read.data ? <p class={QUIET}>Reading the file…</p> : null}
            {marks.note ? <p class={QUIET}>{`No lines marked: ${marks.note}`}</p> : null}
          </div>
        </div>
      ) : (
        <p class={B_NOTE}>{page.note ?? "The package holds no files."}</p>
      )}
      <p class={QUIET}>Nothing in the package is run, and a secrets file's text is never sent.</p>
      {isEditing ? <CodeEditor name={name} args={args} page={page} marks={marks.marks} /> : null}
    </div>
  );
}

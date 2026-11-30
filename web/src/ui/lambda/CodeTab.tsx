/**
 * The Code tab of a Lambda function's page, drawn from its package as data (GET /api/lambda_functions/functions/
 * <name>/code, server/lambda_code.py): cards for its size and handler, the package's findings, then its files as a
 * tree (its own open, the libraries packed with it folded, a filter over every path) beside the file picked, in colour
 * (Lezer, lazy-loaded: code/highlight.ts) with line numbers. A search across its own files (.../code/search, like
 * grep -rn) lists the lines in place of the tree and marks them in the file, and in a Python file a click on a name
 * shows where it's defined and used (.../code/symbol). The file, the line, the search and the name are in the address
 * (file=, line=, q=, symbol=), so back, reload and a link all come back to the same place; the package is downloaded
 * once by the server, so moving between files reads nothing new from AWS.
 */

import { ChevronDown, ChevronRight, Lock, X } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodeMatch, CodePage, PageFile, SearchPage, SymbolPage } from "../../api/code";
import { CopyButton } from "../../blocks/actions";
import { Cards, Findings } from "../../blocks/Shared";
import type { Card } from "../../blocks/types";
import {
  byFile,
  isName,
  languageOf,
  markFound,
  openAtFirst,
  openTo,
  type Piece,
  plainLines,
  type TreeRow,
  toggled,
  treeRows,
  withoutLastBreak,
} from "../../lib/codeTree";
import { kindOfType } from "../../lib/fileKinds";
import { CODE_TAB, functionPage, LAMBDA } from "../../lib/pages";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { FileIcon } from "../s3/FileIcon";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

const CODE_OPTIONS = ["file", "line", "q", "regex", "symbol"];
const MOST_ROWS = 400;
const INDENT_EM = 1.1;
const REGEX_ON = "1";
const PYTHON = "python";

type Highlighter = typeof import("../../code/highlight");
type Parser = Awaited<ReturnType<Highlighter["loadParser"]>>;

let highlighterLoading: Promise<Highlighter> | null = null;

/** A file's lines in colour: plain until the highlighter and the language's parser are in (import(), once each). */
function useHighlighted(source: string, language: string): Piece[][] {
  const [ready, setReady] = useState<{ highlighter: Highlighter; parser: Parser; language: string } | null>(null);
  useEffect(() => {
    let isCurrent = true;
    highlighterLoading ??= import("../../code/highlight");
    highlighterLoading.then(async (highlighter) => {
      const parser = await highlighter.loadParser(language);
      if (isCurrent) setReady({ highlighter, parser, language });
    });
    return () => {
      isCurrent = false;
    };
  }, [language]);
  return useMemo(() => {
    const isReady = ready && ready.language === language;
    const lines = isReady ? ready.highlighter.highlightLines(source, ready.parser) : plainLines(source);
    return withoutLastBreak(lines);
  }, [ready, source, language]);
}

function encoded(name: string): string {
  return encodeURIComponent(name);
}

function codeAddress(name: string, file: string): string {
  const query = file ? `?file=${encoded(file)}` : "";
  return `api/${LAMBDA}/functions/${encoded(name)}/code${query}`;
}

function searchAddress(name: string, pattern: string, regex: boolean): string {
  const query = new URLSearchParams({ q: pattern, regex: regex ? "true" : "false" });
  return `api/${LAMBDA}/functions/${encoded(name)}/code/search?${query}`;
}

function symbolAddress(name: string, symbol: string): string {
  return `api/${LAMBDA}/functions/${encoded(name)}/code/symbol?symbol=${encoded(symbol)}`;
}

/** The tab's address with some of its options changed ('' drops one), the rest kept. */
export function codeRoute(name: string, args: Record<string, string>, change: Record<string, string>): string {
  const kept: Record<string, string> = {};
  for (const option of CODE_OPTIONS) {
    const value = option in change ? change[option] : args[option];
    if (value) kept[option] = value;
  }
  return functionPage(name, CODE_TAB, kept);
}

function go(route: string): void {
  location.hash = route;
}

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

function fileIconKind(path: string) {
  const extension = path.includes(".") ? (path.split(".").pop() ?? "") : "";
  return kindOfType(extension);
}

interface TreeProps {
  name: string;
  args: Record<string, string>;
  page: CodePage;
  shown: string | null;
}

function TreeLine({
  name,
  args,
  row,
  shown,
  onToggle,
}: Omit<TreeProps, "page"> & { row: TreeRow; onToggle: () => void }) {
  const indent = { paddingLeft: `${0.5 + row.depth * INDENT_EM}em` };
  const dim = row.kind === "library" ? " aa-code-library" : "";
  if (row.isFolder) {
    return (
      <li>
        <button type="button" class={`aa-code-row${dim}`} style={indent} aria-expanded={row.isOpen} onClick={onToggle}>
          <span class="aa-code-caret" aria-hidden="true">
            <Icon of={row.isOpen ? ChevronDown : ChevronRight} alone size={13} />
          </span>
          <FileIcon kind="folder" size={15} />
          <span class="aa-code-rowname">{row.name}</span>
          <span class="aa-quiet">{row.files.toLocaleString("en-US")}</span>
        </button>
      </li>
    );
  }
  const isShown = row.path === shown;
  const isSecret = row.kind === "secret";
  return (
    <li>
      <a
        class={`aa-code-row${dim}${isShown ? " aa-on" : ""}${isSecret ? " aa-code-secret" : ""}`}
        style={indent}
        href={codeRoute(name, args, { file: row.path, line: "", symbol: "" })}
        aria-current={isShown ? "true" : undefined}
        title={isSecret ? `${row.path}: looks like a secrets file, so its text isn't shown` : row.path}
      >
        <span class="aa-code-caret" aria-hidden="true" />
        {isSecret ? (
          <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <FileIcon kind={fileIconKind(row.path)} size={15} />
        )}
        <span class="aa-code-rowname">{row.name}</span>
        <span class="aa-quiet">{humanSize(row.size)}</span>
      </a>
    </li>
  );
}

function FileTree({ name, args, page, shown }: TreeProps) {
  const [open, setOpen] = useState(() => openAtFirst(page.files, page.handler_file));
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (shown) setOpen((before) => openTo(before, shown));
  }, [shown]);
  const rows = useMemo(() => treeRows(page.files, open, filter), [page.files, open, filter]);
  const drawn = rows.slice(0, MOST_ROWS);
  return (
    <>
      <input
        class="aa-code-filter"
        type="search"
        placeholder="Filter files by name"
        aria-label="Filter files by name"
        value={filter}
        onInput={(event) => setFilter(event.currentTarget.value)}
      />
      {rows.length ? null : <p class="aa-quiet">{`No file's path holds “${filter}”.`}</p>}
      <ul class="aa-code-tree" aria-label="Files in the package">
        {drawn.map((row) => (
          <TreeLine
            key={row.path}
            name={name}
            args={args}
            row={row}
            shown={shown}
            onToggle={() => setOpen((before) => toggled(before, row.path))}
          />
        ))}
      </ul>
      {rows.length > drawn.length ? (
        <p class="aa-quiet">{`${(rows.length - drawn.length).toLocaleString("en-US")} more lines: filter to find a file.`}</p>
      ) : null}
    </>
  );
}

function SearchBox({ name, args }: { name: string; args: Record<string, string> }) {
  const [text, setText] = useState(args.q ?? "");
  const [regex, setRegex] = useState(args.regex === REGEX_ON);
  useEffect(() => setText(args.q ?? ""), [args.q]);
  const submit = (event: Event) => {
    event.preventDefault();
    go(codeRoute(name, args, { q: text.trim(), regex: regex ? REGEX_ON : "", line: "" }));
  };
  return (
    <form class="aa-code-search" onSubmit={submit}>
      <input
        type="search"
        placeholder="Search its code"
        aria-label="Search its code"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <label class="aa-quiet" title="Read the search as a Python regular expression ((?i) first ignores case)">
        <input type="checkbox" checked={regex} onChange={(event) => setRegex(event.currentTarget.checked)} /> .*
      </label>
      <button type="submit">Search</button>
    </form>
  );
}

function MatchLines({ match }: { match: CodeMatch }) {
  return (
    <ol class="aa-code-context">
      {match.context.map(([number, text]) => (
        <li key={number} class={number === match.line ? "aa-on" : ""}>
          <span class="aa-code-n">{number}</span>
          <span class="aa-code-text">{text}</span>
        </li>
      ))}
    </ol>
  );
}

function searchSummary(page: SearchPage): string {
  const lines = `${page.total.toLocaleString("en-US")} line${page.total === 1 ? "" : "s"}`;
  const files = `${page.files_matched} file${page.files_matched === 1 ? "" : "s"}`;
  return `${lines} in ${files}, of the ${page.files_searched} of its own files read`;
}

function SearchResults({ name, args }: { name: string; args: Record<string, string> }) {
  const pattern = args.q ?? "";
  const read = useRead<SearchPage>(searchAddress(name, pattern, args.regex === REGEX_ON));
  const page = read.data;
  return (
    <section class="aa-code-results" aria-label={`Lines that hold ${pattern}`}>
      <p class="aa-code-results-head">
        <span>{page ? searchSummary(page) : `Searching for “${pattern}”…`}</span>
        <a href={codeRoute(name, args, { q: "", regex: "" })}>
          <Icon of={X} />
          Back to the files
        </a>
      </p>
      {read.error ? <p class="aa-status aa-bad">{read.error}</p> : null}
      {page?.note ? <p class="aa-b-note">{page.note}</p> : null}
      {page && page.total > page.matches.length ? (
        <p class="aa-quiet">{`Showing the first ${page.matches.length}: search for something longer to narrow it.`}</p>
      ) : null}
      {page?.skipped.length ? <p class="aa-quiet">{`Not read: ${page.skipped.join("; ")}.`}</p> : null}
      {page
        ? byFile(page.matches).map(([file, matches]) => (
            <div key={file} class="aa-code-hits">
              <h3>{file}</h3>
              {matches.map((match) => (
                <a
                  key={`${match.file}:${match.line}`}
                  class="aa-code-hit"
                  href={codeRoute(name, args, { file: match.file, line: String(match.line), symbol: "" })}
                >
                  <MatchLines match={match} />
                </a>
              ))}
            </div>
          ))
        : null}
    </section>
  );
}

function Pieces({ pieces, canLookUp }: { pieces: Piece[]; canLookUp: boolean }) {
  return (
    <>
      {pieces.map((piece, index) => {
        const style = `${piece.style}${piece.found ? " aa-code-found" : ""}`;
        const lookUp = canLookUp && isName(piece);
        return (
          <span key={index} class={style || undefined} data-name={lookUp ? piece.text : undefined}>
            {piece.text}
          </span>
        );
      })}
    </>
  );
}

interface FileViewProps {
  name: string;
  args: Record<string, string>;
  page: CodePage;
}

/** The file's lines, in colour once the highlighter is in, the line the address names scrolled to. */
function SourceLines({ name, args, page }: FileViewProps) {
  const source = page.source ?? "";
  const file = page.file ?? "";
  const language = languageOf(file);
  const lines = useHighlighted(source, language);
  const target = Number(args.line) || 0;
  const needle = args.q && args.regex !== REGEX_ON ? args.q : "";
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = box.current;
    if (!list) return;
    const line = target ? list.querySelector<HTMLElement>(`[data-line="${target}"]`) : null;
    list.scrollTop = line ? line.offsetTop - list.clientHeight / 2 : 0;
  }, [file, target]);
  const canLookUp = language === PYTHON;
  const lookUp = (event: MouseEvent) => {
    const picked = (event.target as HTMLElement).closest<HTMLElement>("[data-name]")?.dataset.name;
    if (picked) go(codeRoute(name, args, { symbol: picked }));
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a name is also found with the symbol box, by keyboard
    <ol class={`aa-code-lines${canLookUp ? " aa-code-names" : ""}`} ref={box} onClick={lookUp}>
      {lines.map((pieces, index) => {
        const number = index + 1;
        return (
          <li key={number} data-line={number} class={number === target ? "aa-on" : undefined}>
            <a class="aa-code-n" href={codeRoute(name, args, { line: String(number) })} aria-label={`Line ${number}`}>
              {number}
            </a>
            <span class="aa-code-text">
              <Pieces pieces={needle ? markFound(pieces, needle) : pieces} canLookUp={canLookUp} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function FileView({ name, args, page }: FileViewProps) {
  const file = page.file ?? "";
  const isHandler = file === page.handler_file;
  const size = page.files.find((each: PageFile) => each.path === file)?.size;
  const cell = `ui.code('${name}', file='${file}')`;
  return (
    <section class="aa-code-file" aria-label={file}>
      <header class="aa-code-filehead">
        <code>{file}</code>
        {isHandler ? <span class="aa-pill">handler</span> : null}
        {size === undefined ? null : <span class="aa-quiet">{humanSize(size)}</span>}
        <span class="aa-code-tools">
          {page.source !== null ? <CopyButton text={page.source} label="Copy file" /> : null}
          <CopyButton text={cell} label="Copy as cell" />
        </span>
      </header>
      {page.note ? <p class="aa-b-note">{page.note}</p> : null}
      {page.truncated ? (
        <p class="aa-quiet">{`Only the first ${humanSize(page.source_limit)} of ${file} is shown.`}</p>
      ) : null}
      {page.source !== null ? <SourceLines name={name} args={args} page={page} /> : null}
    </section>
  );
}

function SymbolBox({ name, args }: { name: string; args: Record<string, string> }) {
  const [text, setText] = useState(args.symbol ?? "");
  useEffect(() => setText(args.symbol ?? ""), [args.symbol]);
  const submit = (event: Event) => {
    event.preventDefault();
    go(codeRoute(name, args, { symbol: text.trim() }));
  };
  return (
    <form class="aa-code-symbolbox" onSubmit={submit}>
      <input
        type="search"
        placeholder="Find a Python name: load_orders, Orders.save"
        aria-label="Find where a Python name is defined and used"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit">Find</button>
    </form>
  );
}

function SymbolPanel({ name, args }: { name: string; args: Record<string, string> }) {
  const symbol = args.symbol ?? "";
  const read = useRead<SymbolPage>(symbolAddress(name, symbol));
  const close = () => go(codeRoute(name, args, { symbol: "" }));
  useEscape(close);
  const page = read.data;
  const at = (file: string, line: number) => codeRoute(name, args, { file, line: String(line) });
  return (
    <section class="aa-code-symbol" aria-label={`Where ${symbol} is defined and used`}>
      <header>
        <h3>
          Where <code>{symbol}</code> is defined and used
        </h3>
        <button type="button" class="aa-ghost" onClick={close} aria-label="Close">
          <Icon of={X} alone />
        </button>
      </header>
      {read.reading && !page ? <p class="aa-quiet">Reading its Python files…</p> : null}
      {read.error ? <p class="aa-status aa-bad">{read.error}</p> : null}
      {page?.note ? <p class="aa-b-note">{page.note}</p> : null}
      {page && !page.note && !page.definitions.length ? (
        <p class="aa-quiet">{`Not defined in its own code: it comes from a library or Python itself.`}</p>
      ) : null}
      {page?.definitions.map((definition) => (
        <a
          key={`${definition.file}:${definition.line}`}
          class="aa-code-def"
          href={at(definition.file, definition.line)}
        >
          <span class="aa-quiet">{`${definition.kind} · ${definition.file}:${definition.line}`}</span>
          <code>{definition.signature}</code>
          {definition.doc ? <span>{definition.doc}</span> : null}
        </a>
      ))}
      {page?.uses.length ? (
        <>
          <h4>{`Used ${page.total_uses.toLocaleString("en-US")} time${page.total_uses === 1 ? "" : "s"}`}</h4>
          <ul class="aa-code-uses">
            {page.uses.map((use) => (
              <li key={`${use.file}:${use.line}:${use.kind}`}>
                <a href={at(use.file, use.line)}>
                  <span class="aa-quiet">{`${use.file}:${use.line} · ${use.kind} in ${use.within}`}</span>
                  <code>{use.text.trim()}</code>
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** The Code tab of `name`'s page; file=, line=, q= and symbol= in the address say what it shows. */
export function CodeTab({ name, args }: { name: string; args: Record<string, string> }) {
  const read = useRead<CodePage>(codeAddress(name, args.file ?? ""));
  const last = useRef<CodePage | null>(null);
  if (read.data) last.current = read.data;
  const page = read.data ?? last.current;
  if (!page) {
    return read.error ? (
      <p class="aa-status aa-bad">{`Couldn't read ${name}'s code: ${read.error}`}</p>
    ) : (
      <p class="aa-quiet">Downloading its package from the link Lambda gives…</p>
    );
  }
  const isPython = (page.function.runtime ?? "").startsWith(PYTHON);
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
              <FileTree name={name} args={args} page={page} shown={read.data?.file ?? null} />
            )}
          </aside>
          <div class="aa-code-main">
            {isPython ? <SymbolBox name={name} args={args} /> : null}
            {args.symbol ? <SymbolPanel name={name} args={args} /> : null}
            {read.error ? <p class="aa-status aa-bad">{read.error}</p> : null}
            {read.data ? <FileView name={name} args={args} page={read.data} /> : null}
            {read.reading && !read.data ? <p class="aa-quiet">Reading the file…</p> : null}
          </div>
        </div>
      ) : (
        <p class="aa-b-note">{page.note ?? "The package holds no files."}</p>
      )}
      <p class="aa-quiet">
        Nothing in the package is run, and a secrets file's text is never sent. <a href={report}>See it as a report</a>
      </p>
    </div>
  );
}

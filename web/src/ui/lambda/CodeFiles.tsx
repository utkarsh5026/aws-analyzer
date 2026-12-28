/**
 * The Code tab's files, shared by the tab and its full-window editor: the package as a tree (its own folders open,
 * the libraries packed with it folded, a filter over every path, a dot beside a file with a line worth a look), and a
 * search across its own files like grep -rn, its lines listed in the tree's place, each opening the file on its line.
 */

import { ChevronDown, ChevronRight, Lock, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { CodeMatch, CodePage, SearchPage } from "../../api/code";
import { byFile, openAtFirst, openTo, type TreeRow, toggled, treeRows } from "../../lib/codeTree";
import { isFunctionThing, thingName } from "../../lib/editorThings";
import { kindOfType } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { B_NOTE, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { FileIcon } from "../s3/FileIcon";
import { useRead } from "../useRead";
import { CloseWords } from "./CloseWords";
import { CASE_ON, codeRoute, fileRoute, go, REGEX_ON, searchAddress } from "./codeLinks";

const CODE_LIBRARY = "aa-code-library tw:text-muted";
const CODE_ROW = [
  "aa-code-row tw:flex tw:w-full tw:items-center tw:gap-1.5 tw:py-[3px] tw:px-2 tw:border-0",
  "tw:rounded-md tw:[background:none] tw:text-ink tw:[font:inherit] tw:text-left tw:no-underline",
  "tw:cursor-pointer tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:text-accent-deep tw:[&.aa-on]:font-semibold",
].join(" ");
const CODE_CARET = "aa-code-caret tw:w-[.8em] tw:flex-none tw:text-muted tw:text-[.7rem]";
const CODE_ROWNAME = "aa-code-rowname tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
const CODE_FILTER = [
  "aa-code-filter tw:flex-1 tw:min-w-0 tw:py-1.5 tw:px-[9px] tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-surface tw:text-ink tw:[font:.84rem_var(--sans)] tw:[.aa-ce-side-body_>_&]:flex-none",
].join(" ");
const CODE_SEARCH = [
  "aa-code-search tw:flex tw:gap-1.5 tw:items-center tw:[&_input[type='search']]:flex-1",
  "tw:[&_input[type='search']]:min-w-0 tw:[&_input[type='search']]:py-1.5",
  "tw:[&_input[type='search']]:px-[9px] tw:[&_input[type='search']]:border",
  "tw:[&_input[type='search']]:border-line-2 tw:[&_input[type='search']]:rounded-lg",
  "tw:[&_input[type='search']]:bg-surface tw:[&_input[type='search']]:text-ink",
  "tw:[&_input[type='search']]:[font:.84rem_var(--sans)] tw:[&_label]:inline-flex",
  "tw:[&_label]:gap-[3px] tw:[&_label]:items-center tw:[&_label]:[font:.78rem_var(--mono)]",
  "tw:[&_label]:whitespace-nowrap tw:[&_button]:py-[5px] tw:[&_button]:px-[11px] tw:[&_button]:border",
  "tw:[&_button]:border-line-2 tw:[&:is(html_*)_button]:rounded-lg tw:[&_button]:bg-paper",
  "tw:[&_button]:text-ink tw:[&_button]:[font:.82rem_var(--sans)] tw:[&_button]:cursor-pointer",
].join(" ");
const CODE_CONTEXT = [
  "aa-code-context tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:[font-style:normal] tw:[font-variant:normal] tw:font-normal tw:leading-[1.6] tw:font-mono",
  "tw:[&_li]:grid tw:[&_li]:grid-cols-[4em_minmax(0,1fr)] tw:[&_li.aa-on]:bg-accent-soft",
  "tw:[.aa-code-hit:hover_&]:border-accent tw:text-[.74rem] tw:overflow-hidden",
].join(" ");
const CODE_N = [
  "aa-code-n tw:pr-2.5 tw:border-r tw:border-r-line tw:text-muted tw:text-right tw:no-underline",
  "tw:select-none",
].join(" ");
const CODE_TEXT = [
  "aa-code-text tw:pl-3 tw:whitespace-pre tw:[.aa-code-context_&]:overflow-hidden",
  "tw:[.aa-code-context_&]:text-ellipsis",
].join(" ");
const CODE_HITS = [
  "aa-code-hits tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1 tw:[&_h3]:[font:600_.82rem_var(--mono)]",
  "tw:[&_h3]:[overflow-wrap:anywhere]",
].join(" ");

const CODE_WITHIN = "aa-code-within tw:m-0 tw:mb-0.5 tw:text-muted tw:[font:.74rem_var(--mono)]";

const MOST_ROWS = 400;
const INDENT_EM = 1.1;

/** The kind of file its extension says it is, for its icon. */
export function fileIconKind(path: string) {
  const extension = path.includes(".") ? (path.split(".").pop() ?? "") : "";
  return kindOfType(extension);
}

interface TreeProps {
  name: string;
  /** The function whose files they are, in an editor with several open; the page's own when it isn't said. */
  of?: string;
  /** What to filter the files by, from a box of the caller's; it has a box of its own when it isn't said. */
  filter?: string;
  args: Record<string, string>;
  page: CodePage;
  shown: string | null;
  warned: Set<string>;
}

interface TreeLineProps {
  name: string;
  of: string;
  args: Record<string, string>;
  row: TreeRow;
  shown: string | null;
  isWarned: boolean;
  onToggle: () => void;
}

function FolderLine({ row, onToggle }: { row: TreeRow; onToggle: () => void }) {
  const indent = { paddingLeft: `${0.5 + row.depth * INDENT_EM}em` };
  const dim = row.kind === "library" ? ` ${CODE_LIBRARY}` : "";
  return (
    <li>
      <button type="button" class={`${CODE_ROW}${dim}`} style={indent} aria-expanded={row.isOpen} onClick={onToggle}>
        <span class={CODE_CARET} aria-hidden="true">
          <Icon of={row.isOpen ? ChevronDown : ChevronRight} alone size={13} />
        </span>
        <FileIcon kind="folder" size={15} />
        <span class={CODE_ROWNAME}>{row.name}</span>
        <span class={QUIET}>{row.files.toLocaleString("en-US")}</span>
      </button>
    </li>
  );
}

function TreeLine({ name, of, args, row, shown, isWarned, onToggle }: TreeLineProps) {
  if (row.isFolder) return <FolderLine row={row} onToggle={onToggle} />;
  const indent = { paddingLeft: `${0.5 + row.depth * INDENT_EM}em` };
  const dim = row.kind === "library" ? ` ${CODE_LIBRARY}` : "";
  const isShown = row.path === shown;
  const isSecret = row.kind === "secret";
  return (
    <li>
      <a
        class={`${CODE_ROW}${dim}${isShown ? " aa-on" : ""}${isSecret ? " aa-code-secret tw:[&]:text-warn" : ""}`}
        style={indent}
        href={fileRoute(name, args, of, row.path)}
        aria-current={isShown ? "true" : undefined}
        title={isSecret ? `${row.path}: looks like a secrets file, so its text isn't shown` : row.path}
      >
        <span class={CODE_CARET} aria-hidden="true" />
        {isSecret ? (
          <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <FileIcon kind={fileIconKind(row.path)} size={15} />
        )}
        <span class={CODE_ROWNAME}>{row.name}</span>
        {isWarned ? (
          <span
            class="aa-code-warned tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-warn"
            title="A line here is worth a look"
          />
        ) : null}
        {row.size < 0 ? null : <span class={QUIET}>{humanSize(row.size)}</span>}
      </a>
    </li>
  );
}

/** The box that narrows the files to those whose path holds what's typed. */
export function FileFilter({ filter, onFilter }: { filter: string; onFilter: (filter: string) => void }) {
  return (
    <input
      class={CODE_FILTER}
      type="search"
      placeholder="Filter files by name"
      aria-label="Filter files by name"
      value={filter}
      onInput={(event) => onFilter(event.currentTarget.value)}
    />
  );
}

/** The package's files as a tree with a filter, the file shown highlighted and the folders to it opened. */
export function FileTree({ name, of = name, filter: asked, args, page, shown, warned }: TreeProps) {
  const [open, setOpen] = useState(() => openAtFirst(page.files, page.handler_file));
  const [typed, setFilter] = useState("");
  const filter = asked ?? typed;
  useEffect(() => {
    if (shown) setOpen((before) => openTo(before, shown));
  }, [shown]);
  const rows = useMemo(() => treeRows(page.files, open, filter), [page.files, open, filter]);
  const drawn = rows.slice(0, MOST_ROWS);
  return (
    <>
      {asked === undefined ? <FileFilter filter={filter} onFilter={setFilter} /> : null}
      {rows.length ? null : <p class={QUIET}>{`No file's path holds “${filter}”.`}</p>}
      <ul
        class="aa-code-tree tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]"
        aria-label={isFunctionThing(of) ? `Files in ${of}'s package` : `Files of ${thingName(of)}`}
      >
        {drawn.map((row) => (
          <TreeLine
            key={row.path}
            name={name}
            of={of}
            args={args}
            row={row}
            shown={shown}
            isWarned={warned.has(row.path)}
            onToggle={() => setOpen((before) => toggled(before, row.path))}
          />
        ))}
      </ul>
      {rows.length > drawn.length ? (
        <p
          class={QUIET}
        >{`${(rows.length - drawn.length).toLocaleString("en-US")} more lines: filter to find a file.`}</p>
      ) : null}
    </>
  );
}

/** The box that searches the function's own code; Enter puts the search in the address. */
export function SearchBox({ name, args }: { name: string; args: Record<string, string> }) {
  const [text, setText] = useState(args.q ?? "");
  const [regex, setRegex] = useState(args.regex === REGEX_ON);
  const [matchCase, setMatchCase] = useState(args.case === CASE_ON);
  useEffect(() => setText(args.q ?? ""), [args.q]);
  const submit = (event: Event) => {
    event.preventDefault();
    const options = { regex: regex ? REGEX_ON : "", case: matchCase ? CASE_ON : "" };
    go(codeRoute(name, args, { q: text.trim(), ...options, line: "" }));
  };
  return (
    <form class={CODE_SEARCH} onSubmit={submit}>
      <input
        type="search"
        placeholder="Search its code"
        aria-label="Search its code"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <label class={QUIET} title="Match case: tell upper from lower case letters">
        <input
          type="checkbox"
          aria-label="Match case"
          checked={matchCase}
          onChange={(event) => setMatchCase(event.currentTarget.checked)}
        />{" "}
        Aa
      </label>
      <label
        class={QUIET}
        title="Read the search as a regular expression, in functions' code a Python one; it can run over several lines"
      >
        <input type="checkbox" checked={regex} onChange={(event) => setRegex(event.currentTarget.checked)} /> .*
      </label>
      <button type="submit">Search</button>
    </form>
  );
}

function MatchLines({ match }: { match: CodeMatch }) {
  return (
    <ol class={CODE_CONTEXT}>
      {match.context.map(([number, text]) => (
        <li key={number} class={number >= match.line && number <= match.end_line ? "aa-on" : ""}>
          <span class={CODE_N}>{number}</span>
          <span class={CODE_TEXT}>{text}</span>
        </li>
      ))}
    </ol>
  );
}

function searchSummary(page: SearchPage): string {
  const lines = `${page.total.toLocaleString("en-US")} match${page.total === 1 ? "" : "es"}`;
  const files = `${page.files_matched} file${page.files_matched === 1 ? "" : "s"}`;
  return `${lines} in ${files}, of the ${page.files_searched} of its own files read`;
}

interface ResultsProps {
  name: string;
  of?: string;
  args: Record<string, string>;
}

/** The lines the address's search found in a function's code, which the server reads. */
export function SearchResults({ name, of = name, args }: ResultsProps) {
  const { data, error } = useRead<SearchPage>(searchAddress(of, args));
  return <FoundLines name={name} of={of} args={args} page={data} error={error} />;
}

/** What a search found, by file, each line opening its file there. */
export function FoundLines({
  name,
  of = name,
  args,
  page,
  error,
}: ResultsProps & { page: SearchPage | null; error: string }) {
  const pattern = args.q ?? "";
  const searchFor = (word: string) => codeRoute(name, args, { q: word, regex: "", case: "" });
  return (
    <section
      class="aa-code-results tw:flex tw:flex-col tw:gap-2.5 tw:text-[.84rem]"
      aria-label={`Lines that hold ${pattern}`}
    >
      <p class="aa-code-results-head tw:flex tw:flex-wrap tw:justify-between tw:gap-1.5 tw:m-0">
        <span>{page ? searchSummary(page) : `Searching for “${pattern}”…`}</span>
        <a href={codeRoute(name, args, { q: "", regex: "", case: "" })}>
          <Icon of={X} />
          Clear the search
        </a>
      </p>
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {page?.note ? <p class={B_NOTE}>{page.note}</p> : null}
      {page ? <CloseWords words={page.did_you_mean} to={searchFor} /> : null}
      {page && page.total > page.matches.length ? (
        <p class={QUIET}>{`Showing the first ${page.matches.length}: search for something longer to narrow it.`}</p>
      ) : null}
      {page?.skipped.length ? <p class={QUIET}>{`Not read: ${page.skipped.join("; ")}.`}</p> : null}
      {page
        ? byFile(page.matches).map(([file, matches]) => (
            <div key={file} class={CODE_HITS}>
              <h3>{file}</h3>
              {matches.map((match) => (
                <a
                  key={`${match.file}:${match.line}`}
                  class="aa-code-hit tw:block tw:mb-1.5 tw:text-inherit tw:no-underline"
                  href={fileRoute(name, args, of, match.file, match.line)}
                >
                  {match.within ? <p class={CODE_WITHIN}>{`in ${match.within}`}</p> : null}
                  <MatchLines match={match} />
                </a>
              ))}
            </div>
          ))
        : null}
    </section>
  );
}

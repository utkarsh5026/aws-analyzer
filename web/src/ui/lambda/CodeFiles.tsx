/**
 * The Code tab's files, shared by the tab and its full-window editor: the package as a tree (its own folders open,
 * the libraries packed with it folded, a filter over every path, a dot beside a file with a line worth a look), and a
 * search across its own files like grep -rn, each line found listed in the tree's place, each opening the file on its line.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { VscCaseSensitive, VscChevronDown, VscChevronRight, VscLock, VscRegex, VscSearch } from "react-icons/vsc";
import type { CodeMatch, CodePage, SearchPage } from "../../api/code";
import { byFile, openAtFirst, openTo, type TreeRow, toggled, treeRows } from "../../lib/codeTree";
import { isFunctionThing, thingName } from "../../lib/editorThings";
import { humanSize } from "../../lib/progress";
import { Codicon, TOOL } from "../editor/codicons";
import { LanguageIcon } from "../editor/LanguageIcon";
import { B_NOTE, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";
import { CloseWords } from "./CloseWords";
import { CASE_ON, codeRoute, fileRoute, go, REGEX_ON, searchAddress } from "./codeLinks";

const CODE_LIBRARY = "aa-code-library tw:text-muted";
const CODE_ROW = [
  "aa-code-row tw:relative tw:flex tw:w-full tw:h-5.5 tw:items-center tw:gap-1 tw:py-0 tw:pr-2 tw:border-0",
  "tw:[background:none] tw:text-ink tw:[font:inherit] tw:text-left tw:no-underline tw:cursor-pointer",
  "tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-accent-soft",
].join(" ");
const CODE_CARET = "aa-code-caret tw:grid tw:flex-none tw:place-items-center tw:w-4 tw:text-ink";
const CODE_ROWNAME = "aa-code-rowname tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
/** The line down from each folder a row is in, shown while the tree is pointed at. */
const CODE_GUIDES = [
  "tw:absolute tw:inset-y-0 tw:left-4 tw:opacity-0 tw:group-hover/tree:opacity-100 tw:pointer-events-none",
  "tw:[background:repeating-linear-gradient(to_right,var(--line-2)_0_1px,transparent_1px_8px)]",
].join(" ");
/** What a row says besides its name, only while it's pointed at. */
const CODE_ROWMORE = [
  "tw:ml-auto tw:pl-2 tw:flex-none tw:text-muted tw:text-[11px] tw:opacity-0 tw:[.aa-code-row:hover_&]:opacity-100",
  "tw:[.aa-code-row:focus-visible_&]:opacity-100",
].join(" ");
const CODE_FILTER = [
  "aa-code-filter tw:flex-none tw:min-w-0 tw:h-[26px] tw:px-1.5 tw:border tw:border-line-2 tw:rounded-sm",
  "tw:bg-surface tw:text-ink tw:[font:13px_var(--sans)] tw:[.aa-ce-side-body_>_&]:mx-3 tw:[.aa-ce-side-body_>_&]:mb-1.5",
].join(" ");
/** One box as VS Code's search: the words, then a switch for case, one for patterns, and the button. */
const CODE_SEARCH = [
  "aa-code-search tw:flex tw:items-center tw:gap-0.5 tw:h-[26px] tw:pr-0.5 tw:border tw:border-line-2 tw:rounded-sm",
  "tw:bg-surface tw:focus-within:border-accent tw:[&_input[type='search']]:flex-1",
  "tw:[&_input[type='search']]:min-w-0 tw:[&_input[type='search']]:h-full tw:[&_input[type='search']]:px-1.5",
  "tw:[&_input[type='search']]:border-0 tw:[&_input[type='search']]:[background:none]",
  "tw:[&_input[type='search']]:[outline:none]! tw:[&_input[type='search']]:text-ink",
  "tw:[&_input[type='search']]:[font:13px_var(--sans)]",
].join(" ");
const CODE_SWITCH = [
  "tw:relative tw:grid tw:flex-none tw:place-items-center tw:w-5 tw:h-5 tw:rounded-[3px] tw:text-ink tw:cursor-pointer",
  "tw:hover:bg-paper-2 tw:has-[:checked]:bg-accent-soft tw:has-[:focus-visible]:[outline:1px_solid_var(--accent)]",
  "tw:[&_input]:absolute tw:[&_input]:inset-0 tw:[&_input]:m-0 tw:[&_input]:opacity-0 tw:[&_input]:cursor-pointer",
].join(" ");
const CODE_HIT = [
  "aa-code-hit tw:flex tw:items-center tw:gap-2 tw:h-5.5 tw:pl-6 tw:pr-2 tw:text-ink tw:no-underline",
  "tw:[font:12px_var(--mono)] tw:whitespace-nowrap tw:hover:bg-paper-2",
].join(" ");
const CODE_FOUND = "tw:p-0 tw:rounded-xs tw:text-inherit tw:[background:var(--code-found)]";
const CODE_HITS = [
  "aa-code-hits tw:[.aa-ce-side_&]:-mx-3 tw:[&_h3]:flex tw:[&_h3]:items-center tw:[&_h3]:gap-1.5 tw:[&_h3]:h-5.5 tw:[&_h3]:m-0",
  "tw:[&_h3]:px-3 tw:[&_h3]:[font:13px_var(--sans)]",
].join(" ");
const CODE_COUNT = [
  "tw:ml-auto tw:flex-none tw:min-w-4.5 tw:px-1.5 tw:rounded-full tw:bg-paper-2 tw:text-[11px] tw:leading-4.5",
  "tw:text-center",
].join(" ");

/** How much of a found line is kept before what was searched for. */
const WORDS_BEFORE = 18;
const MOST_ROWS = 400;
const INDENT_PX = 8;
const TREE_EDGE_PX = 8;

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

function Guides({ depth }: { depth: number }) {
  return depth ? <span class={CODE_GUIDES} style={{ width: `${depth * INDENT_PX}px` }} aria-hidden="true" /> : null;
}

function FolderLine({ row, onToggle }: { row: TreeRow; onToggle: () => void }) {
  const indent = { paddingLeft: `${TREE_EDGE_PX + row.depth * INDENT_PX}px` };
  const dim = row.kind === "library" ? ` ${CODE_LIBRARY}` : "";
  return (
    <li>
      <button type="button" class={`${CODE_ROW}${dim}`} style={indent} aria-expanded={row.isOpen} onClick={onToggle}>
        <Guides depth={row.depth} />
        <span class={CODE_CARET}>
          <Codicon of={row.isOpen ? VscChevronDown : VscChevronRight} />
        </span>
        <span class={CODE_ROWNAME}>{row.name}</span>
        <span class={CODE_ROWMORE}>{`${row.files.toLocaleString("en-US")} file${row.files === 1 ? "" : "s"}`}</span>
      </button>
    </li>
  );
}

function TreeLine({ name, of, args, row, shown, isWarned, onToggle }: TreeLineProps) {
  if (row.isFolder) return <FolderLine row={row} onToggle={onToggle} />;
  const indent = { paddingLeft: `${TREE_EDGE_PX + row.depth * INDENT_PX}px` };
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
        <Guides depth={row.depth} />
        {isSecret ? <Codicon of={VscLock} /> : <LanguageIcon path={row.path} />}
        <span class={CODE_ROWNAME}>{row.name}</span>
        {isWarned ? (
          <span
            class="aa-code-warned tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-warn"
            title="A line here is worth a look"
          />
        ) : null}
        {row.size < 0 ? null : <span class={CODE_ROWMORE}>{humanSize(row.size)}</span>}
      </a>
    </li>
  );
}

/** The box that narrows the files to those whose path holds what's typed. */
interface FilterProps {
  filter: string;
  onFilter: (filter: string) => void;
  /** Whether it's typed in as soon as it shows. */
  isFocused?: boolean;
}

export function FileFilter({ filter, onFilter, isFocused = false }: FilterProps) {
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (isFocused) box.current?.focus();
  }, []);
  return (
    <input
      ref={box}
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
        class="aa-code-tree tw:m-0 tw:p-0 tw:list-none tw:group/tree tw:[font:13px_var(--sans)]"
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
  const search = (words: string) => {
    const options = { regex: regex ? REGEX_ON : "", case: matchCase ? CASE_ON : "" };
    go(codeRoute(name, args, { q: words.trim(), ...options, line: "" }));
  };
  const submit = (event: Event) => {
    event.preventDefault();
    search(text);
  };
  return (
    <form class={CODE_SEARCH} onSubmit={submit}>
      <input
        type="search"
        placeholder="Search its code"
        aria-label="Search its code"
        value={text}
        onInput={(event) => {
          const typed = event.currentTarget.value;
          setText(typed);
          if (!typed && args.q) search(typed);
        }}
      />
      <label class={CODE_SWITCH} title="Match case: tell upper from lower case letters">
        <input
          type="checkbox"
          aria-label="Match case"
          checked={matchCase}
          onChange={(event) => setMatchCase(event.currentTarget.checked)}
        />
        <Codicon of={VscCaseSensitive} />
      </label>
      <label
        class={CODE_SWITCH}
        title="Read the search as a regular expression, in functions' code a Python one; it can run over several lines"
      >
        <input
          type="checkbox"
          aria-label="Regular expression"
          checked={regex}
          onChange={(event) => setRegex(event.currentTarget.checked)}
        />
        <Codicon of={VscRegex} />
      </label>
      <button type="submit" class={`${TOOL} tw:w-5! tw:h-5!`} aria-label="Search" title="Search (Enter)">
        <Codicon of={VscSearch} size={14} />
      </button>
    </form>
  );
}

/** The line a match is on, from a little before the words searched for, which are marked. */
function MatchLine({ match, needle }: { match: CodeMatch; needle: string }) {
  const line = (match.context.find(([number]) => number === match.line)?.[1] ?? "").trim();
  const at = needle ? line.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) return <span class="tw:truncate">{line}</span>;
  const start = at > WORDS_BEFORE ? at - WORDS_BEFORE : 0;
  return (
    <span class="tw:min-w-0 tw:truncate">
      {start ? "…" : ""}
      {line.slice(start, at)}
      <mark class={CODE_FOUND}>{line.slice(at, at + needle.length)}</mark>
      {line.slice(at + needle.length)}
    </span>
  );
}

function searchSummary(page: SearchPage): string {
  if (!page.total) return "No matches";
  const lines = `${page.total.toLocaleString("en-US")} match${page.total === 1 ? "" : "es"}`;
  const files = `${page.files_matched} file${page.files_matched === 1 ? "" : "s"}`;
  return `${lines} in ${files}`;
}

interface ResultsProps {
  name: string;
  of?: string;
  args: Record<string, string>;
  /** Whether to offer a way out of the search beside its summary, where there's room. */
  hasClear?: boolean;
}

/** The lines the address's search found in a function's code, which the server reads. */
export function SearchResults({ name, of = name, args, hasClear }: ResultsProps) {
  const { data, error } = useRead<SearchPage>(searchAddress(of, args));
  return <FoundLines name={name} of={of} args={args} hasClear={hasClear ?? false} page={data} error={error} />;
}

/** What a search found, by file, each line opening its file there. */
export function FoundLines({
  name,
  of = name,
  args,
  hasClear = false,
  page,
  error,
}: ResultsProps & { page: SearchPage | null; error: string }) {
  const pattern = args.q ?? "";
  const searchFor = (word: string) => codeRoute(name, args, { q: word, regex: "", case: "" });
  return (
    <section
      class="aa-code-results tw:flex tw:flex-col tw:gap-1.5 tw:[font:13px_var(--sans)]"
      aria-label={`Lines that hold ${pattern}`}
    >
      <p class="aa-code-results-head tw:flex tw:flex-wrap tw:justify-between tw:gap-1.5 tw:m-0">
        <span class={QUIET} title={page ? `${page.files_searched} of its own files searched` : undefined}>
          {page ? searchSummary(page) : `Searching for “${pattern}”…`}
        </span>
        {hasClear ? (
          <a class="tw:text-accent" href={codeRoute(name, args, { q: "", regex: "", case: "" })}>
            Clear the search
          </a>
        ) : null}
      </p>
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {page?.note ? <p class={B_NOTE}>{page.note}</p> : null}
      {page ? <CloseWords words={page.did_you_mean} to={searchFor} /> : null}
      {page && page.total > page.matches.length ? (
        <p class={QUIET}>{`Showing the first ${page.matches.length}: search for something longer to narrow it.`}</p>
      ) : null}
      {page?.skipped.length ? (
        <p class={`${QUIET} tw:m-0 tw:text-[12px]`}>{`Not read: ${page.skipped.join("; ")}.`}</p>
      ) : null}
      {page
        ? byFile(page.matches).map(([file, matches]) => (
            <div key={file} class={CODE_HITS}>
              <h3 title={file}>
                <LanguageIcon path={file} />
                <span class="tw:min-w-0 tw:truncate">{file}</span>
                <span class={CODE_COUNT}>{matches.length}</span>
              </h3>
              {matches.map((match) => (
                <a
                  key={`${match.file}:${match.line}`}
                  class={CODE_HIT}
                  href={fileRoute(name, args, of, match.file, match.line)}
                  title={match.within ? `Line ${match.line}, in ${match.within}` : `Line ${match.line}`}
                >
                  <MatchLine match={match} needle={args.regex === REGEX_ON ? "" : pattern} />
                  <span class="tw:ml-auto tw:text-muted">{match.line}</span>
                </a>
              ))}
            </div>
          ))
        : null}
    </section>
  );
}

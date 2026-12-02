/**
 * The Code tab's files, shared by the tab and its full-window editor: the package as a tree (its own folders open,
 * the libraries packed with it folded, a filter over every path, a dot beside a file with a line worth a look), and a
 * search across its own files like grep -rn, its lines listed in the tree's place, each opening the file on its line.
 */

import { ChevronDown, ChevronRight, Lock, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { CodeMatch, CodePage, SearchPage } from "../../api/code";
import { byFile, openAtFirst, openTo, type TreeRow, toggled, treeRows } from "../../lib/codeTree";
import { kindOfType } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { FileIcon } from "../s3/FileIcon";
import { useRead } from "../useRead";
import { codeRoute, go, REGEX_ON, searchAddress } from "./codeLinks";

const MOST_ROWS = 400;
const INDENT_EM = 1.1;

function fileIconKind(path: string) {
  const extension = path.includes(".") ? (path.split(".").pop() ?? "") : "";
  return kindOfType(extension);
}

interface TreeProps {
  name: string;
  args: Record<string, string>;
  page: CodePage;
  shown: string | null;
  warned: Set<string>;
}

interface TreeLineProps {
  name: string;
  args: Record<string, string>;
  row: TreeRow;
  shown: string | null;
  isWarned: boolean;
  onToggle: () => void;
}

function FolderLine({ row, onToggle }: { row: TreeRow; onToggle: () => void }) {
  const indent = { paddingLeft: `${0.5 + row.depth * INDENT_EM}em` };
  const dim = row.kind === "library" ? " aa-code-library" : "";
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

function TreeLine({ name, args, row, shown, isWarned, onToggle }: TreeLineProps) {
  if (row.isFolder) return <FolderLine row={row} onToggle={onToggle} />;
  const indent = { paddingLeft: `${0.5 + row.depth * INDENT_EM}em` };
  const dim = row.kind === "library" ? " aa-code-library" : "";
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
        {isWarned ? <span class="aa-code-warned" title="A line here is worth a look" /> : null}
        <span class="aa-quiet">{humanSize(row.size)}</span>
      </a>
    </li>
  );
}

/** The package's files as a tree with a filter, the file shown highlighted and the folders to it opened. */
export function FileTree({ name, args, page, shown, warned }: TreeProps) {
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
            isWarned={warned.has(row.path)}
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

/** The box that searches the function's own code; Enter puts the search in the address. */
export function SearchBox({ name, args }: { name: string; args: Record<string, string> }) {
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

/** The lines the address's search found, by file, each opening its file on that line. */
export function SearchResults({ name, args }: { name: string; args: Record<string, string> }) {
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

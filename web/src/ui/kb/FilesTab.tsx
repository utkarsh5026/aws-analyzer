/**
 * A knowledge base's Files tab, drawn from GET /api/bedrock_kb/kbs/<kb>/files: the verdict on its files
 * (what to fix is the Overview's), the command that syncs each data source that needs it, to copy, then every file next to Bedrock's record of it,
 * problems first, a chip per state and a search that narrow the list in the page with no new read. A click opens the
 * file beside the list (FilePanel), ‹ › stepping through the files shown. The address holds the chip, the search,
 * the order and the file open, so any of them can be linked to;
 * with follow=1 the file open is followed into the index (FileTrace) in place of the list.
 */

import { RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { type FilesPage, filesAddress, type KbFile, type StateCount } from "../../api/kb";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { changedAgo, readAgo } from "../../lib/ago";
import { ALL_STATES, chipCounts, FILE_SORTS, FILES_TAB, filesShown, kbPage, stepFile } from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { CHIP, GHOST, PILL, QUIET, SR, STATUS } from "../look";
import { SmallTrouble, Trouble } from "../nim/Said";
import { type VerdictLink, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { FilePanel } from "./FilePanel";
import { kbActions } from "./kbActions";
import { LazyFileTrace } from "./LazyConnections";
import { SyncCommands } from "./SyncCommands";

const RUNS_SEARCH = [
  "aa-runs-search tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-surface",
  "tw:[flex:1_1_320px] tw:min-w-0",
].join(" ");
const RUNS_WINDOW = [
  "aa-runs-window tw:flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.85rem]",
  "tw:[&_select]:py-[5px] tw:[&_select]:px-2.5 tw:[&_select]:border tw:[&_select]:border-line-2",
  "tw:[&:is(html_*)_select]:rounded-[7px] tw:[&_select]:bg-surface",
].join(" ");
const KB_FILE = [
  "aa-kb-file tw:grid tw:grid-cols-[10.5em_minmax(0,2fr)_5.5em_5.5em_minmax(0,3fr)] tw:gap-2.5",
  "tw:items-center tw:w-full tw:py-[7px] tw:px-3 tw:border-0 tw:[background:none] tw:text-left",
  "tw:cursor-pointer tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)]",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
  "tw:[.aa-with-panel_&]:grid-cols-[10.5em_minmax(0,1fr)_4.8em]",
].join(" ");
const KB_FILE_NAME = [
  "aa-kb-file-name tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
  "tw:[font:.84rem_var(--mono)]",
].join(" ");
const KB_FILE_NOTE = [
  "aa-kb-file-note tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-muted",
  "tw:text-[.8rem] tw:[.aa-with-panel_&]:hidden",
].join(" ");
const RUNS = [
  "aa-runs tw:[.aa-pagetabs_+_&]:mt-4.5 tw:flex tw:flex-col tw:gap-3",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:font-mono",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[&_button]:[font:inherit] tw:[&_button]:text-inherit tw:[&_select]:[font:inherit]",
  "tw:[&_select]:text-inherit tw:[&_input]:[font:inherit] tw:[&_input]:text-inherit",
  "tw:[&_:is(button,select,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,select,input):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(button,select,input):focus-visible]:rounded-md",
].join(" ");
const KB = "aa-kb tw:[&_h2]:mt-0 tw:[&_h2]:mx-0 tw:[&_h2]:mb-1.5 tw:[&_h2]:text-[.9rem] tw:[&_h2]:font-semibold";
/** The list, and the file open beside it. */
const BODY = [
  "aa-runs-body tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-4 tw:items-start",
  "tw:[&.aa-with-panel]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]",
].join(" ");
const RUN_LIST = [
  "aa-run-list tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[&_>_li_+_li]:border-t tw:[&_>_li_+_li]:border-t-line",
].join(" ");

const kept = new Map<string, FilesPage>();
const REFRESH = "?refresh=true";

/** A knowledge base's files, kept for the session; `readAgain` asks the server to read them afresh. */
function useFiles(name: string) {
  const address = filesAddress(name);
  const [page, setPage] = useState<FilesPage | null>(kept.get(address) ?? null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (again: boolean) => {
    if (!again && kept.has(address)) return;
    setReading(true);
    setError("");
    try {
      const answer = await api<FilesPage>(again ? `${address}${REFRESH}` : address);
      kept.set(address, answer);
      setPage(answer);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    read(false);
  }, [address]);

  return { page, error, reading, readAgain: () => read(true) };
}

interface Place {
  state: string;
  search: string;
  sort: string;
  file: string;
  ask: string;
}

function placeOf(args: Record<string, string>): Place {
  return {
    state: args.state ?? ALL_STATES,
    search: args.search ?? "",
    sort: args.sort ?? "",
    file: args.file ?? "",
    ask: args.ask ?? "",
  };
}

function go(name: string, place: Place, replace = false): void {
  const address = kbPage(name, FILES_TAB, { ...place });
  if (replace) history.replaceState(null, "", address);
  else location.hash = address;
}

interface ChipsProps {
  page: FilesPage;
  place: Place;
  onPick: (state: string) => void;
}

function Chips({ page, place, onPick }: ChipsProps) {
  const counts = chipCounts(page.files, page.counts, place.search);
  const chips: StateCount[] = [{ state: ALL_STATES, label: "All", tone: "", count: page.files.length }, ...page.counts];
  return (
    <fieldset class="aa-runs-chips tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
      <legend class={SR}>Keep only</legend>
      {chips.map((chip) => (
        <button
          key={chip.state}
          type="button"
          class={`${CHIP} aa-kb-chip-${chip.tone || "plain"}${chip.state === place.state ? " aa-on" : ""}`}
          aria-pressed={chip.state === place.state}
          disabled={chip.state !== ALL_STATES && !counts[chip.state]}
          onClick={() => onPick(chip.state === place.state ? ALL_STATES : chip.state)}
        >
          {`${chip.label} ${counts[chip.state] ?? 0}`}
        </button>
      ))}
    </fieldset>
  );
}

interface ControlsProps {
  place: Place;
  reading: boolean;
  onSearch: (search: string) => void;
  onSort: (sort: string) => void;
  onReadAgain: () => void;
}

function Controls({ place, reading, onSearch, onSort, onReadAgain }: ControlsProps) {
  return (
    <div class="aa-runs-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      <input
        type="search"
        class={RUNS_SEARCH}
        aria-label="Search the files"
        placeholder="Search names, folders and reasons… (.pdf keeps PDFs)"
        value={place.search}
        onInput={(event) => onSearch(event.currentTarget.value)}
      />
      <label class={RUNS_WINDOW}>
        <span>Order</span>
        <select value={place.sort} onChange={(event) => onSort(event.currentTarget.value)}>
          {FILE_SORTS.map((sort) => (
            <option key={sort.key} value={sort.key}>
              {sort.label}
            </option>
          ))}
        </select>
      </label>
      <button class={GHOST} type="button" onClick={onReadAgain} disabled={reading}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
    </div>
  );
}

function FileRow({ file, isOpen, onOpen }: { file: KbFile; isOpen: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        class={`${KB_FILE}${isOpen ? " aa-on" : ""}`}
        aria-expanded={isOpen}
        onClick={onOpen}
        title={file.uri}
      >
        <span class={`${PILL} aa-tone-${file.tone}`}>{file.state_label}</span>
        <span class={KB_FILE_NAME}>
          <span class="aa-kb-file-folder tw:text-muted">{file.folder}</span>
          {file.name}
        </span>
        <span class="aa-kb-file-size tw:text-right tw:[font-variant-numeric:tabular-nums] tw:text-[.82rem]">
          {file.size === null ? "—" : humanSize(file.size)}
        </span>
        <span class="aa-kb-file-age tw:text-muted tw:text-[.8rem] tw:[.aa-with-panel_&]:hidden">
          {changedAgo(file.modified) || "—"}
        </span>
        <span class={KB_FILE_NOTE}>{file.note}</span>
      </button>
    </li>
  );
}

function readNote(page: FilesPage, shown: number): string {
  const sources = Object.keys(page.sources).length;
  const what = `${page.files.length.toLocaleString()} files from ${sources} ${sources === 1 ? "data source" : "data sources"}`;
  const kept = shown === page.files.length ? "" : `, ${shown.toLocaleString()} shown`;
  const when = page.from_memory ? `read ${readAgo(page.read_at)}` : `read in ${page.seconds.toFixed(1)}s`;
  return `${what}${kept}: S3 next to Bedrock's document list, ${when}.`;
}

function Problems({ page }: { page: FilesPage }) {
  const lines: string[] = [];
  for (const [id, parts] of Object.entries(page.truncated)) {
    const where = page.sources[id] ?? id;
    lines.push(`${where}: the read stopped at ${page.limit?.toLocaleString() ?? "its limit"} ${parts.join(" and ")}.`);
  }
  for (const [id, errors] of Object.entries(page.errors)) {
    const where = page.sources[id] ?? id;
    for (const [part, code] of Object.entries(errors)) lines.push(`Couldn't read ${where}'s ${part}: ${code}.`);
  }
  return (
    <>
      {lines.map((line) => (
        <SmallTrouble key={line} class={STATUS}>
          {line}
        </SmallTrouble>
      ))}
    </>
  );
}

/** The verdict's button: the Overview's numbered fixes, when there are any. */
function overviewLinks(page: FilesPage, name: string): VerdictLink[] {
  return page.findings.length ? [{ label: "What to fix", href: kbPage(name), isPrimary: true }] : [];
}

/** The Files tab: what needs doing, then the files and the one open. */
export function FilesTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const { page, error, reading, readAgain } = useFiles(name);
  const [search, setSearch] = useState(args.search ?? "");
  const place: Place = { ...placeOf(args), search };

  useEffect(() => setSearch(args.search ?? ""), [args.search]);

  const move = (changes: Partial<Place>) => go(name, { ...place, ...changes });
  const typed = (words: string) => {
    setSearch(words);
    go(name, { ...place, search: words }, true);
  };
  const shown = page ? filesShown(page.files, place) : [];
  const open = page?.files.find((file) => file.uri === place.file || file.key === place.file) ?? null;
  const steps = { previous: open && stepFile(shown, open.uri, -1), next: open && stepFile(shown, open.uri, 1) };
  const openFile = (file: KbFile | null) => move({ file: file?.key ?? "", ask: "" });

  if (open && args.follow) return <LazyFileTrace kb={name} file={open} args={args} {...steps} />;
  return (
    <ActionsContext.Provider value={kbActions(name, service)}>
      <section class={`${RUNS} ${KB}`} aria-label="Files">
        {error ? <Trouble>{`Couldn't read the files: ${error}`}</Trouble> : null}
        {!page && reading ? (
          <Waiting service="bedrock_kb">Listing its files in S3 and in Bedrock's document list…</Waiting>
        ) : null}
        {page ? (
          <>
            <div class="tw:flex tw:flex-col tw:gap-3 tw:mb-1">
              <VerdictPanel verdict={page.verdict} links={overviewLinks(page, name)} />
              <SyncCommands steps={page.syncs} />
            </div>
            <Problems page={page} />
            <Controls
              place={place}
              reading={reading}
              onSearch={typed}
              onSort={(sort) => move({ sort })}
              onReadAgain={readAgain}
            />
            <Chips page={page} place={place} onPick={(state) => move({ state })} />
            <p class={`${QUIET} aa-runs-note tw:m-0`}>{readNote(page, shown.length)}</p>
            <div class={`${BODY}${open ? " aa-with-panel" : ""}`}>
              {shown.length ? (
                <ol class={`${RUN_LIST} aa-kb-files`}>
                  {shown.map((file) => (
                    <FileRow
                      key={file.uri}
                      file={file}
                      isOpen={file.uri === open?.uri}
                      onOpen={() => openFile(file.uri === open?.uri ? null : file)}
                    />
                  ))}
                </ol>
              ) : (
                <p class={QUIET}>No file matches: pick another chip or change the search.</p>
              )}
              {open ? (
                <FilePanel
                  key={open.uri}
                  kb={name}
                  listed={open}
                  question={place.ask}
                  {...steps}
                  onOpen={openFile}
                  onAsk={(ask) => move({ ask })}
                />
              ) : null}
            </div>
          </>
        ) : null}
      </section>
    </ActionsContext.Provider>
  );
}

/**
 * A knowledge base's Files tab, drawn from GET /api/bedrock_kb/kbs/<kb>/files: what needs doing (the findings, and
 * the command that syncs each data source that needs it, to copy), then every file next to Bedrock's record of it,
 * problems first, a chip per state and a search that narrow the list in the page with no new read. A click opens the
 * file beside the list (FilePanel), ‹ › stepping through the files shown. The address holds the chip, the search,
 * the order and the file open, so any of them can be linked to.
 */

import { RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { type FilesPage, filesAddress, type KbFile, type StateCount, type SyncStep } from "../../api/kb";
import type { Service } from "../../api/types";
import { ActionsContext, CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { changedAgo, readAgo } from "../../lib/ago";
import {
  ALL_STATES,
  chipCounts,
  FILE_SORTS,
  FILES_TAB,
  filesShown,
  kbActionRoute,
  kbPage,
  stepFile,
} from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { FilePanel } from "./FilePanel";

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

function Syncs({ syncs }: { syncs: SyncStep[] }) {
  if (!syncs.length) return null;
  return (
    <section class="aa-kb-syncs" aria-label="To sync">
      <h2>To sync</h2>
      <p class="aa-quiet">
        This page never starts a sync: a sync changes the index. Run the command for each data source that needs one.
      </p>
      <ul>
        {syncs.map((sync) => (
          <li key={sync.data_source_id}>
            <span class="aa-kb-sync-name">{sync.data_source}</span>
            <code>{sync.command}</code>
            <CopyButton text={sync.command} />
          </li>
        ))}
      </ul>
    </section>
  );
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
    <fieldset class="aa-runs-chips">
      <legend class="aa-sr">Keep only</legend>
      {chips.map((chip) => (
        <button
          key={chip.state}
          type="button"
          class={`aa-chip aa-kb-chip-${chip.tone || "plain"}${chip.state === place.state ? " aa-on" : ""}`}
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
    <div class="aa-runs-controls">
      <input
        type="search"
        class="aa-runs-search"
        aria-label="Search the files"
        placeholder="Search names, folders and reasons… (.pdf keeps PDFs)"
        value={place.search}
        onInput={(event) => onSearch(event.currentTarget.value)}
      />
      <label class="aa-runs-window">
        <span>Order</span>
        <select value={place.sort} onChange={(event) => onSort(event.currentTarget.value)}>
          {FILE_SORTS.map((sort) => (
            <option key={sort.key} value={sort.key}>
              {sort.label}
            </option>
          ))}
        </select>
      </label>
      <button class="aa-ghost" type="button" onClick={onReadAgain} disabled={reading}>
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
        class={`aa-kb-file${isOpen ? " aa-on" : ""}`}
        aria-expanded={isOpen}
        onClick={onOpen}
        title={file.uri}
      >
        <span class={`aa-pill aa-tone-${file.tone}`}>{file.state_label}</span>
        <span class="aa-kb-file-name">
          <span class="aa-kb-file-folder">{file.folder}</span>
          {file.name}
        </span>
        <span class="aa-kb-file-size">{file.size === null ? "—" : humanSize(file.size)}</span>
        <span class="aa-kb-file-age">{changedAgo(file.modified) || "—"}</span>
        <span class="aa-kb-file-note">{file.note}</span>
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
        <p key={line} class="aa-status aa-bad">
          {line}
        </p>
      ))}
    </>
  );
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
  const actions = {
    offered: new Set(service.commands.map((command) => command.name)),
    run: (action: Parameters<typeof kbActionRoute>[1]) => {
      const route = kbActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const shown = page ? filesShown(page.files, place) : [];
  const open = page?.files.find((file) => file.uri === place.file || file.key === place.file) ?? null;
  const openFile = (file: KbFile | null) => move({ file: file?.key ?? "", ask: "" });

  return (
    <ActionsContext.Provider value={actions}>
      <section class="aa-runs aa-kb" aria-label="Files">
        {error ? <p class="aa-status aa-bad">{`Couldn't read the files: ${error}`}</p> : null}
        {!page && reading ? <p class="aa-quiet">Listing its files in S3 and in Bedrock's document list…</p> : null}
        {page ? (
          <>
            <Findings
              block={{ kind: "findings", items: page.findings, empty: "Every file is indexed and up to date with S3." }}
            />
            <Syncs syncs={page.syncs} />
            <Problems page={page} />
            <Controls
              place={place}
              reading={reading}
              onSearch={typed}
              onSort={(sort) => move({ sort })}
              onReadAgain={readAgain}
            />
            <Chips page={page} place={place} onPick={(state) => move({ state })} />
            <p class="aa-quiet aa-runs-note">{readNote(page, shown.length)}</p>
            <div class={`aa-runs-body${open ? " aa-with-panel" : ""}`}>
              {shown.length ? (
                <ol class="aa-run-list aa-kb-files">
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
                <p class="aa-quiet">No file matches: pick another chip or change the search.</p>
              )}
              {open ? (
                <FilePanel
                  key={open.uri}
                  kb={name}
                  listed={open}
                  question={place.ask}
                  previous={stepFile(shown, open.uri, -1)}
                  next={stepFile(shown, open.uri, 1)}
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

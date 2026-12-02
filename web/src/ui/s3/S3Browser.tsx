/**
 * S3's browser: every bucket, then a bucket's folders and files, one level at a time (or everything below a folder
 * with Include subfolders), with the file picked shown beside the list. Paste an s3:// path, a bucket's name or a
 * console link to go there. The folder is listed by the server a page at a time and kept here, so searching,
 * sorting and the type chips cost no AWS request; only opening a folder, listing more and reading a file do.
 */

import {
  ArrowUp,
  ChartPie,
  Check,
  CornerDownRight,
  Ellipsis,
  ExternalLink,
  HeartPulse,
  Pencil,
  RotateCw,
  Settings,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { BrowsedEntry, OpenedPath, Service } from "../../api/types";
import { bucketPage } from "../../lib/bucketPages";
import { kindOfType } from "../../lib/fileKinds";
import {
  browseRoute,
  countTypes,
  filterEntries,
  isTypeAsked,
  type Kind,
  parentUri,
  parseFilter,
  placeOf,
  type SortColumn,
  sortEntries,
  toggleType,
  totalsOf,
} from "../../lib/folder";
import { typeOfName } from "../../lib/preview";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { FileIcon } from "./FileIcon";
import { FileList, type ListProps, type Sorting } from "./FileList";
import { FilePanel } from "./FilePanel";
import { FolderPanel } from "./FolderPanel";
import { Picks } from "./Picks";
import { LIST_LIMIT, type Listing, useFolder } from "./useFolder";
import { useFolderChanges } from "./useFolderChanges";

const FIRST_CHIPS = 4;
const CHIP_ICON_SIZE = 14;
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "folders", label: "Folders" },
  { kind: "files", label: "Files" },
];
const FIRST_SORT: Sorting = { column: "name", descending: false };
const DESCENDING_FIRST = new Set<SortColumn>(["size", "modified"]);

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

function titleOf(uri: string): string {
  if (!uri) return "All buckets";
  return uri.replace(/\/$/, "").split("/").at(-1) || uri;
}

function fileFromUri(uri: string): BrowsedEntry {
  const key = uri.replace(/^s3:\/\/[^/]+\//, "");
  const name = key.split("/").at(-1) ?? key;
  return {
    kind: "file",
    name,
    key,
    uri,
    size: null,
    modified: null,
    storage_class: "STANDARD",
    archived: false,
    type: typeOfName(name),
    types: [],
  };
}

function useClickAway(box: { current: HTMLElement | null }, isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const away = (event: Event) => {
      if (box.current && !box.current.contains(event.target as Node)) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);
}

interface PathFormProps {
  uri: string;
  onNotice: (notice: string) => void;
  onDone: () => void;
}

function PathForm({ uri, onNotice, onDone }: PathFormProps) {
  const [text, setText] = useState(uri || "s3://");
  const box = useRef<HTMLFormElement>(null);
  useClickAway(box, true, onDone);
  useEffect(() => {
    const input = box.current?.querySelector("input");
    input?.focus();
    input?.select();
  }, []);

  const go = async (event: Event) => {
    event.preventDefault();
    onNotice("");
    try {
      const opened = await api<OpenedPath>(`api/s3/open?${new URLSearchParams({ path: text })}`);
      onNotice(opened.notice);
      location.hash = browseRoute({ uri: opened.folder, file: opened.file });
      onDone();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <form class="aa-s3-path" ref={box} onSubmit={go}>
      <label class="aa-sr" for="aa-s3-path">
        Go to an S3 path
      </label>
      <input
        id="aa-s3-path"
        type="text"
        value={text}
        spellcheck={false}
        placeholder="s3://bucket/folder/, a bucket's name or a console link"
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class="aa-run">
        Go
      </button>
    </form>
  );
}

function Trail({ listing, uri, deep }: { listing: Listing | null; uri: string; deep: boolean }) {
  const crumbs = listing?.crumbs ?? [{ label: titleOf(uri), uri }];
  return (
    <nav class="aa-s3-trail" aria-label="Where this folder is">
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        return [
          index ? (
            <span key={`${crumb.uri}-sep`} aria-hidden="true">
              /
            </span>
          ) : null,
          isLast ? (
            <span key={crumb.uri} aria-current="page">
              {crumb.label}
            </span>
          ) : (
            <a key={crumb.uri} href={browseRoute({ uri: crumb.uri, deep })}>
              {crumb.label}
            </a>
          ),
        ];
      })}
    </nav>
  );
}

function MoreMenu({ uri, listing }: { uri: string; listing: Listing | null }) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickAway(box, isOpen, () => setOpen(false));
  const bucket = /^s3:\/\/([^/]+)\//.exec(uri)?.[1] ?? "";
  if (!bucket && !listing?.console) return null;
  return (
    <div class="aa-s3-more" ref={box}>
      <button
        type="button"
        class="aa-ghost aa-s3-icon"
        aria-expanded={isOpen}
        aria-label="More about this folder"
        title="What takes the space, bucket settings, the AWS console"
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={Ellipsis} alone />
      </button>
      {isOpen ? (
        <ul class="aa-s3-menu">
          {bucket ? (
            <li>
              <a href={routeFor("s3", "summary", { uri, run: "1" })} onClick={() => setOpen(false)}>
                <Icon of={ChartPie} />
                What takes the space
              </a>
            </li>
          ) : null}
          {bucket ? (
            <li>
              <a href={routeFor("s3", "bucket_info", { bucket, run: "1" })} onClick={() => setOpen(false)}>
                <Icon of={Settings} />
                Bucket settings
              </a>
            </li>
          ) : null}
          {listing?.console ? (
            <li>
              <a href={listing.console} target="_blank" rel="noreferrer noopener" onClick={() => setOpen(false)}>
                <Icon of={ExternalLink} />
                AWS console
              </a>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

interface AddressProps {
  uri: string;
  deep: boolean;
  listing: Listing | null;
  onRefresh: () => void;
}

/**
 * One line for where you are and what you can do about it: up, refresh, the path as links (a click on its empty end,
 * or the pencil, turns it into a box to type or paste a path), subfolders on or off, and a menu for the rest.
 */
function AddressBar({ uri, deep, listing, onRefresh }: AddressProps) {
  const [isEditing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const bucket = /^s3:\/\/([^/]+)\//.exec(uri)?.[1] ?? "";
  useEffect(() => setEditing(false), [uri]);
  const edit = () => setEditing(true);

  return (
    <>
      <div class="aa-s3-actions">
        <MaybeLink
          href={uri ? browseRoute({ uri: parentUri(uri), deep }) : ""}
          label=<Icon of={ArrowUp} alone />
          title="The folder above"
        />
        <button
          type="button"
          class="aa-ghost aa-s3-icon"
          onClick={onRefresh}
          title="List this folder again"
          aria-label="Refresh"
        >
          <Icon of={RotateCw} alone />
        </button>
        {isEditing ? (
          <PathForm uri={uri} onNotice={setNotice} onDone={() => setEditing(false)} />
        ) : (
          <div class="aa-s3-address">
            <Trail listing={listing} uri={uri} deep={deep} />
            <button
              type="button"
              class="aa-s3-address-end"
              onClick={edit}
              title="Type or paste a path"
              aria-label="Type or paste a path"
            >
              <Icon of={Pencil} alone />
            </button>
          </div>
        )}
        {bucket ? (
          <a
            class={`aa-ghost aa-s3-deep${deep ? " aa-pressed" : ""}`}
            href={browseRoute({ uri, deep: !deep })}
            title={
              deep
                ? "Listing everything below this folder: click to list one level"
                : "List everything below this folder too"
            }
          >
            <Icon of={deep ? Check : CornerDownRight} />
            Subfolders
          </a>
        ) : null}
        {bucket ? (
          <a class="aa-ghost" href={bucketPage(bucket)} title="This bucket's health, deleted files, uploads and plans">
            <Icon of={HeartPulse} />
            Bucket
          </a>
        ) : null}
        <MoreMenu uri={uri} listing={listing} />
      </div>
      {notice ? (
        <p class="aa-s3-notice" role="status">
          {notice}
        </p>
      ) : null}
    </>
  );
}

interface SearchProps {
  text: string;
  kind: Kind;
  entries: BrowsedEntry[];
  onText: (text: string) => void;
  onKind: (kind: Kind) => void;
  children?: ComponentChildren;
}

function shownTypes(entries: BrowsedEntry[], text: string, isWide: boolean) {
  const types = countTypes(entries);
  if (isWide) return { types, hidden: 0 };
  const shown = types.filter((type, index) => index < FIRST_CHIPS || isTypeAsked(text, type.type));
  return { types: shown, hidden: types.length - shown.length };
}

function Search({ text, kind, entries, onText, onKind, children }: SearchProps) {
  const [isWide, setWide] = useState(false);
  const { types, hidden } = shownTypes(entries, text, isWide);
  return (
    <div class="aa-s3-search">
      <label class="aa-sr" for="aa-s3-find">
        Search this folder
      </label>
      <input
        id="aa-s3-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Search names: words, .csv, part-0*"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class="aa-seg" aria-label="Show">
        {KINDS.map((each) => (
          <button
            key={each.kind}
            type="button"
            class={each.kind === kind ? "aa-on" : ""}
            aria-pressed={each.kind === kind}
            onClick={() => onKind(each.kind)}
          >
            {each.label}
          </button>
        ))}
      </fieldset>
      {types.map((type) => {
        const isOn = isTypeAsked(text, type.type);
        return (
          <button
            key={type.type}
            type="button"
            class={`aa-chip${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            title={`${count(type.files, "file")}, ${humanSize(type.bytes)}`}
            onClick={() => onText(toggleType(text, type.type))}
          >
            <FileIcon kind={kindOfType(type.type)} size={CHIP_ICON_SIZE} />
            {`.${type.type} ${type.files.toLocaleString("en-US")}`}
          </button>
        );
      })}
      {hidden || isWide ? (
        <button
          type="button"
          class="aa-chip aa-s3-more-types"
          aria-expanded={isWide}
          title={isWide ? "Show fewer types" : `${count(hidden, "more type")} of file`}
          onClick={() => setWide(!isWide)}
        >
          {isWide ? "Fewer" : `+${hidden}`}
        </button>
      ) : null}
      <span class="aa-s3-gap" />
      {children}
    </div>
  );
}

function listedWords(listing: Listing): string {
  const totals = totalsOf(listing.entries);
  if (!listing.crumbs.length || listing.crumbs.length === 1) return count(totals.folders, "bucket");
  const parts = [count(totals.folders, "folder"), count(totals.files, "file")];
  if (totals.files) parts.push(`${humanSize(totals.bytes)}${listing.deep ? "" : " at this level"}`);
  if (totals.archived) parts.push(`${count(totals.archived, "file")} archived`);
  return parts.join(" · ");
}

function ListingLine({ listing, onMore }: { listing: Listing; onMore: () => void }) {
  if (listing.listing) {
    return (
      <p class="aa-s3-line" role="status">
        <span class="aa-spin" aria-hidden="true" />
        {`${listedWords(listing)} so far · listing the rest…`}
      </p>
    );
  }
  if (listing.stopped) {
    const why = listing.failure
      ? `Stopped: ${listing.failure}`
      : `Listed the first ${LIST_LIMIT.toLocaleString("en-US")} or so`;
    return (
      <p class="aa-s3-line" role="status">
        {`${listedWords(listing)} · ${why}. The search, the counts and the sort cover only these. `}
        <button type="button" class="aa-ghost" onClick={onMore}>
          List more
        </button>
      </p>
    );
  }
  return <p class="aa-s3-line">{listedWords(listing)}</p>;
}

interface LookUpProps {
  text: string;
  listing: Listing;
  onLookUp: (text: string) => Promise<number>;
}

function LookUp({ text, listing, onLookUp }: LookUpProps) {
  const [said, setSaid] = useState("");
  const words = parseFilter(text).words;
  const word = words.length === 1 ? (words[0] ?? "") : "";
  useEffect(() => setSaid(""), [text]);
  if (!listing.more || !word || word.includes("/")) return null;
  const ask = async () => {
    const found = await onLookUp(word);
    setSaid(`S3 has ${count(found, "name")} starting with '${word}'.`);
  };
  return (
    <p class="aa-s3-line">
      {said || "Not everything here is listed. "}
      {said ? null : (
        <button type="button" class="aa-ghost" onClick={ask}>
          {`Ask S3 for names starting with '${word}'`}
        </button>
      )}
    </p>
  );
}

function Problem({ listing }: { listing: Listing }) {
  if (listing.error) {
    return (
      <div class="aa-s3-problem" role="alert">
        <p class="aa-s3-problem-head">{`Couldn't list ${listing.uri || "the buckets"}`}</p>
        <p>{listing.explanation}</p>
        <p class="aa-quiet">
          <code>{listing.error}</code>
        </p>
      </div>
    );
  }
  if (listing.failure && !listing.entries.length) {
    return (
      <div class="aa-s3-problem" role="alert">
        <p class="aa-s3-problem-head">Couldn't reach the server</p>
        <p>{listing.failure}</p>
      </div>
    );
  }
  return null;
}

function nextSorting(sorting: Sorting, column: SortColumn): Sorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: DESCENDING_FIRST.has(column) };
}

function emptyWords(listing: Listing, text: string): string {
  if (!listing.entries.length) return listing.uri ? "This folder is empty." : "These credentials can see no buckets.";
  return text ? `Nothing listed here matches '${text}'.` : "Nothing here of that kind.";
}

function ListPart({ listing, text, list }: { listing: Listing; text: string; list: ListProps }) {
  if (!list.entries.length) return <p class="aa-s3-empty">{emptyWords(listing, text)}</p>;
  return <FileList {...list} />;
}

export function S3Browser({ service, args }: { service: Service; args: Record<string, string> }) {
  const place = placeOf(args);
  const [refreshed, setRefreshed] = useState(0);
  const { listing, listMore, lookUp } = useFolder(place.uri, place.deep, refreshed);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);

  const [checked, setChecked] = useState<Map<string, BrowsedEntry>>(new Map());

  useEffect(() => {
    setText("");
    setChecked(new Map());
  }, [place.uri, place.deep]);

  const entries = listing?.entries ?? [];
  const shown = useMemo(
    () => sortEntries(filterEntries(entries, text, kind), sorting.column, sorting.descending, place.deep),
    [entries, text, kind, sorting, place.deep],
  );
  const files = shown.filter((entry) => entry.kind === "file");
  const pickedAt = files.findIndex((entry) => entry.uri === place.file);
  const picked = place.file ? (files[pickedAt] ?? entries.find((entry) => entry.uri === place.file)) : undefined;
  const fileHref = (file: BrowsedEntry | undefined) => (file ? browseRoute({ ...place, file: file.uri }) : "");
  const hrefOf = (entry: BrowsedEntry) =>
    entry.kind === "file" ? fileHref(entry) : browseRoute({ uri: entry.uri, deep: place.deep });
  const prefix = place.uri.replace(/^s3:\/\/[^/]+\//, "");
  const bucket = /^s3:\/\/([^/]+)\//.exec(place.uri)?.[1] ?? "";
  const changes = useFolderChanges(listing);
  const fresh = useMemo(() => new Set(changes?.added ?? []), [changes]);
  const check = (entry: BrowsedEntry, isChecked: boolean) => {
    const next = new Map(checked);
    if (isChecked) next.set(entry.uri, entry);
    else next.delete(entry.uri);
    setChecked(next);
  };
  const checkAll = (isChecked: boolean) => {
    const next = new Map(checked);
    for (const entry of shown) {
      if (entry.kind === "bucket") continue;
      if (isChecked) next.set(entry.uri, entry);
      else next.delete(entry.uri);
    }
    setChecked(next);
  };
  const hasFolderPanel = Boolean(bucket && listing && !listing.error && !place.file);

  return (
    <div class="aa-s3">
      <h1 class="aa-sr">{titleOf(place.uri)}</h1>
      <AddressBar uri={place.uri} deep={place.deep} listing={listing} onRefresh={() => setRefreshed(refreshed + 1)} />
      {listing ? (
        <>
          <Problem listing={listing} />
          {listing.error ? null : (
            <>
              <Search text={text} kind={kind} entries={entries} onText={setText} onKind={setKind}>
                <ListingLine listing={listing} onMore={listMore} />
              </Search>
              <LookUp text={text} listing={listing} onLookUp={lookUp} />
            </>
          )}
        </>
      ) : (
        <p class="aa-s3-line" role="status">
          <span class="aa-spin" aria-hidden="true" />
          {place.uri ? `Listing ${place.uri}…` : "Listing the buckets…"}
        </p>
      )}
      <div class={`aa-s3-body${place.file || hasFolderPanel ? " aa-with-file" : ""}`}>
        {listing && !listing.error ? (
          <ListPart
            listing={listing}
            text={text}
            list={{
              entries: shown,
              prefix,
              deep: place.deep,
              picked: place.file,
              sorting,
              onSort: (column) => setSorting(nextSorting(sorting, column)),
              hrefOf,
              fresh,
              checked: new Set(checked.keys()),
              onCheck: check,
              onCheckAll: checkAll,
              bar: checked.size ? <Picks picks={[...checked.values()]} onClear={() => setChecked(new Map())} /> : null,
            }}
          />
        ) : null}
        {hasFolderPanel && listing ? (
          <FolderPanel listing={listing} bucket={bucket} prefix={prefix} changes={changes} />
        ) : null}
        {place.file ? (
          <FilePanel
            entry={picked ?? fileFromUri(place.file)}
            service={service}
            previous={fileHref(files[pickedAt - 1])}
            next={pickedAt < 0 ? "" : fileHref(files[pickedAt + 1])}
            close={browseRoute({ ...place, file: "" })}
          />
        ) : null}
      </div>
    </div>
  );
}

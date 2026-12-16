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
  lookupWord,
  parentUri,
  placeOf,
  rankEntries,
  type Scope,
  type ScopeChoice,
  type SortColumn,
  scopeChoices,
  scopePlace,
  scopeRoot,
  sortEntries,
  toggleType,
  totalsOf,
} from "../../lib/folder";
import { typeOfName } from "../../lib/preview";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { CHIP, GHOST, QUIET, RUN, SEG, SPIN, SR } from "../look";
import { FileIcon } from "./FileIcon";
import { FileList, type ListProps, type Sorting } from "./FileList";
import { FilePanel } from "./FilePanel";
import { FolderPanel } from "./FolderPanel";
import { Picks } from "./Picks";
import { LIST_LIMIT, type Listing, useFolder } from "./useFolder";
import { useFolderChanges } from "./useFolderChanges";
import { SEARCH_PAUSE_MS, useWideSearch, type WideSearch } from "./useWideSearch";

const S3_PATH = [
  "aa-s3-path tw:flex-1 tw:min-w-0 tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:box-border tw:border",
  "tw:rounded-lg tw:bg-surface tw:pt-0 tw:pr-[3px] tw:pb-0 tw:pl-0 tw:border-accent",
  "tw:[outline:2px_solid_var(--accent-soft)] tw:[&_input]:flex-1 tw:[&_input]:min-w-0",
  "tw:[&_input]:h-full tw:[&_input]:py-0 tw:[&_input]:px-2.5 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&_input]:text-ink tw:[&_input]:[font:.86rem_var(--mono)]",
  "tw:[&_input]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_input]:[outline:none]",
].join(" ");
const S3_TRAIL = [
  "aa-s3-trail tw:[flex:0_1_auto] tw:min-w-0 tw:flex tw:gap-[2px_6px] tw:overflow-hidden tw:text-muted",
  "tw:[font:.84rem_var(--mono)] tw:whitespace-nowrap tw:[&_a]:text-accent tw:[&_a]:no-underline",
  "tw:[&_a:hover]:underline tw:[&_[aria-current]]:text-ink tw:[&_[aria-current]]:font-semibold",
  "tw:[&_[aria-current]]:overflow-hidden tw:[&_[aria-current]]:text-ellipsis",
].join(" ");
const S3_ICON = [
  "aa-s3-icon tw:justify-center tw:w-8 tw:[&:is(html_*)]:[&]:p-0 tw:[.aa-s3-panel-bar_&]:w-7",
  "tw:[.aa-s3-panel-bar_&]:h-7 tw:[.aa-s3-panel-bar_&]:p-0 tw:[.aa-s3-panel-bar_&]:inline-flex",
  "tw:[.aa-s3-panel-bar_&]:items-center tw:[.aa-s3-panel-bar_&]:justify-center",
  "tw:[.aa-s3-panel-bar_&:is(html_*)]:border-transparent tw:[.aa-s3-panel-bar_&]:[background:none]",
  "tw:[.aa-s3-panel-bar_&:hover]:border-line-2",
].join(" ");
const S3_MENU = [
  "aa-s3-menu tw:absolute tw:right-0 tw:top-[calc(100%_+_6px)] tw:z-30 tw:min-w-[220px] tw:m-0 tw:p-1.5",
  "tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface tw:[box-shadow:var(--shadow)]",
  "tw:[&_a]:flex tw:[&_a]:items-center tw:[&_a]:gap-2 tw:[&_a]:py-[7px] tw:[&_a]:px-2.5",
  "tw:[&_a]:rounded-[7px] tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a:hover]:bg-accent-soft",
  "tw:[&_a:hover]:text-accent tw:[&_a:focus-visible]:bg-accent-soft tw:[&_a:focus-visible]:text-accent",
].join(" ");
const S3_ACTIONS = [
  "aa-s3-actions tw:flex tw:items-center tw:gap-1.5 tw:mt-1 tw:mx-0 tw:mb-2.5 tw:text-[.84rem]",
  "tw:[&_.aa-pressed]:border-accent tw:[&_.aa-pressed]:text-accent tw:[&_.aa-pressed]:bg-accent-soft",
].join(" ");
const S3_ADDRESS = [
  "aa-s3-address tw:flex-1 tw:min-w-0 tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:box-border tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-surface tw:pt-0 tw:pr-0.5 tw:pb-0 tw:pl-2.5",
  "tw:hover:border-accent",
].join(" ");
const S3_ADDRESS_END = [
  "aa-s3-address-end tw:flex-1 tw:[align-self:stretch] tw:flex tw:items-center tw:justify-end",
  "tw:min-w-8 tw:py-0 tw:px-2 tw:border-0 tw:[background:none] tw:text-muted tw:[cursor:text]",
].join(" ");
const S3_SEARCH = [
  "aa-s3-search tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2.5",
  "tw:[&_input[type=search]]:[flex:1_1_150px] tw:[&_input[type=search]]:max-w-[280px]",
  "tw:[&_input[type=search]]:min-w-[120px] tw:[&_input[type=search]]:py-[5px]",
  "tw:[&_input[type=search]]:px-2.5 tw:[&_input[type=search]]:border",
  "tw:[&_input[type=search]]:border-line-2 tw:[&:is(html_*)_input[type=search]]:rounded-lg",
  "tw:[&_input[type=search]]:bg-surface tw:[&_input[type=search]]:text-ink",
  "tw:[&_input[type=search]]:[font:.86rem_var(--mono)]",
  "tw:[&_input[type=search]]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[&:is(html_*)_input:focus]:[outline:2px_solid_var(--accent-soft)]",
  "tw:[&:is(html_*)_input:focus]:border-accent",
].join(" ");
const S3_LINE = [
  "aa-s3-line tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-1 tw:mx-0 tw:mb-2 tw:text-muted",
  "tw:text-[.84rem] tw:[.aa-s3-search_&]:mt-0 tw:[.aa-s3-search_&]:mr-0 tw:[.aa-s3-search_&]:mb-0",
  "tw:[.aa-s3-search_&]:ml-auto tw:[.aa-s3-search_&]:text-[.8rem]",
].join(" ");
const S3_PROBLEM = [
  "aa-s3-problem tw:mt-2 tw:mx-0 tw:mb-3.5 tw:py-3 tw:px-4 tw:border tw:border-line tw:border-l-3",
  "tw:border-l-bad tw:rounded-[10px] tw:bg-surface tw:[&_p]:my-1 tw:[&_p]:mx-0",
].join(" ");
const S3_PROBLEM_HEAD = "aa-s3-problem-head tw:font-semibold";
const S3_EMPTY = [
  "aa-s3-empty tw:p-7 tw:border tw:border-dashed tw:border-line-2 tw:rounded-[10px] tw:text-muted",
  "tw:text-center",
].join(" ");
const S3_CLASS = [
  "aa-s3 tw:[:where(&):is(html_*)_:is(button,input)]:[font:inherit]",
  "tw:[:where(&)_:is(button,input)]:text-inherit",
  "tw:[&_:is(a,button,input,section):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(a,button,input,section):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(a,button,input,section):focus-visible]:rounded-md tw:[&_code]:font-mono",
  "tw:[&_code]:text-[.88em]",
].join(" ");
const S3_BODY = [
  "aa-s3-body tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-4 tw:[align-items:start]",
  "tw:[&.aa-with-file]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]",
  "tw:[@media(max-width:1100px)]:[&:is(html_*).aa-with-file]:grid-cols-[minmax(0,1fr)]",
].join(" ");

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
    <form class={S3_PATH} ref={box} onSubmit={go}>
      <label class={SR} for="aa-s3-path">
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
      <button type="submit" class={RUN}>
        Go
      </button>
    </form>
  );
}

function Trail({ listing, uri, deep }: { listing: Listing | null; uri: string; deep: boolean }) {
  const crumbs = listing?.crumbs ?? [{ label: titleOf(uri), uri }];
  return (
    <nav class={S3_TRAIL} aria-label="Where this folder is">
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
    <div class="aa-s3-more tw:relative" ref={box}>
      <button
        type="button"
        class={`${GHOST} ${S3_ICON}`}
        aria-expanded={isOpen}
        aria-label="More about this folder"
        title="What takes the space, bucket settings, the AWS console"
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={Ellipsis} alone />
      </button>
      {isOpen ? (
        <ul class={S3_MENU}>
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
      <div class={S3_ACTIONS}>
        <MaybeLink
          href={uri ? browseRoute({ uri: parentUri(uri), deep }) : ""}
          label=<Icon of={ArrowUp} alone />
          title="The folder above"
        />
        <button
          type="button"
          class={`${GHOST} ${S3_ICON}`}
          onClick={onRefresh}
          title="List this folder again"
          aria-label="Refresh"
        >
          <Icon of={RotateCw} alone />
        </button>
        {isEditing ? (
          <PathForm uri={uri} onNotice={setNotice} onDone={() => setEditing(false)} />
        ) : (
          <div class={S3_ADDRESS}>
            <Trail listing={listing} uri={uri} deep={deep} />
            <button
              type="button"
              class={S3_ADDRESS_END}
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
            class={`${GHOST} aa-s3-deep${deep ? " aa-pressed" : ""}`}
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
          <a class={GHOST} href={bucketPage(bucket)} title="This bucket's health, deleted files, uploads and plans">
            <Icon of={HeartPulse} />
            Bucket
          </a>
        ) : null}
        <MoreMenu uri={uri} listing={listing} />
      </div>
      {notice ? (
        <p class="aa-s3-notice tw:-mt-1 tw:mx-0 tw:mb-2.5 tw:text-warn tw:text-[.86rem]" role="status">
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
  /** Where the search looks, offered while something's typed. */
  scope: Scope;
  scopes: ScopeChoice[];
  onScope: (scope: Scope) => void;
  children?: ComponentChildren;
}

/** Where the search box looks: this folder (the first choice, always), with its subfolders, or the whole bucket. */
function ScopeSwitch({ scope, scopes, onScope }: Pick<SearchProps, "scope" | "scopes" | "onScope">) {
  return (
    <fieldset class={`${SEG} aa-s3-scope`} aria-label="Search in">
      {scopes.map((each) => (
        <button
          key={each.scope}
          type="button"
          class={each.scope === scope ? "aa-on" : ""}
          aria-pressed={each.scope === scope}
          title={each.scope === "here" ? "What's listed here" : "Every name below, read by many threads at once"}
          onClick={() => onScope(each.scope)}
        >
          {each.label}
        </button>
      ))}
    </fieldset>
  );
}

function shownTypes(entries: BrowsedEntry[], text: string, isWide: boolean) {
  const types = countTypes(entries);
  if (isWide) return { types, hidden: 0 };
  const shown = types.filter((type, index) => index < FIRST_CHIPS || isTypeAsked(text, type.type));
  return { types: shown, hidden: types.length - shown.length };
}

function Search({ text, kind, entries, onText, onKind, scope, scopes, onScope, children }: SearchProps) {
  const [isWide, setWide] = useState(false);
  const { types, hidden } = shownTypes(entries, text, isWide);
  return (
    <div class={S3_SEARCH}>
      <label class={SR} for="aa-s3-find">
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
      {text.trim() && scopes.length > 1 ? <ScopeSwitch scope={scope} scopes={scopes} onScope={onScope} /> : null}
      <fieldset class={SEG} aria-label="Show">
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
            class={`${CHIP}${isOn ? " aa-on" : ""}`}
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
          class={`${CHIP} aa-s3-more-types tw:[.aa-s3-search_&]:text-accent`}
          aria-expanded={isWide}
          title={isWide ? "Show fewer types" : `${count(hidden, "more type")} of file`}
          onClick={() => setWide(!isWide)}
        >
          {isWide ? "Fewer" : `+${hidden}`}
        </button>
      ) : null}
      <span class="aa-s3-gap tw:flex-1 tw:[.aa-s3-search_&]:hidden" />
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
      <p class={S3_LINE} role="status">
        <span class={SPIN} aria-hidden="true" />
        {`${listedWords(listing)} so far · listing the rest…`}
      </p>
    );
  }
  if (listing.stopped) {
    const why = listing.failure
      ? `Stopped: ${listing.failure}`
      : `Listed the first ${LIST_LIMIT.toLocaleString("en-US")} or so`;
    return (
      <p class={S3_LINE} role="status">
        {`${listedWords(listing)} · ${why}. The search, the counts and the sort cover only these. `}
        <button type="button" class={GHOST} onClick={onMore}>
          List more
        </button>
      </p>
    );
  }
  return <p class={S3_LINE}>{listedWords(listing)}</p>;
}

/** Asks S3 for the names starting with what's typed, while the folder isn't all listed: a pause after typing. */
function useAutoLookUp(
  text: string,
  listing: Listing | null,
  isHere: boolean,
  onLookUp: (text: string) => Promise<number>,
) {
  const [said, setSaid] = useState("");
  const word = lookupWord(text);
  const isWanted = Boolean(isHere && word && listing?.more && !listing.deep && !listing.lookedUp.includes(word));
  useEffect(() => {
    setSaid("");
    if (!isWanted) return;
    const timer = setTimeout(() => {
      onLookUp(word)
        .then((found) => setSaid(`S3 has ${count(found, "name")} here starting with '${word}'.`))
        .catch(() => setSaid(""));
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [word, isWanted, listing?.uri]);
  return said;
}

function matches(amount: number): string {
  return `${amount.toLocaleString("en-US")} ${amount === 1 ? "match" : "matches"}`;
}

function wideCount(search: WideSearch): string {
  return matches(search.entries.length);
}

function WideLine({
  search,
  uri,
  scope,
  onStop,
}: {
  search: WideSearch;
  uri: string;
  scope: Scope;
  onStop: () => void;
}) {
  const place = scopePlace(uri, scope);
  if (search.searching) {
    return (
      <p class={S3_LINE} role="status">
        <span class={SPIN} aria-hidden="true" />
        {`${wideCount(search)} ${place} so far · ${search.scanned.toLocaleString("en-US")} names checked… `}
        <button type="button" class={GHOST} onClick={onStop}>
          Stop
        </button>
      </p>
    );
  }
  const searched = search.searched;
  const read = `read ${search.scanned.toLocaleString("en-US")} names`;
  let why = "";
  if (search.problem) why = ` · Stopped: ${search.problem}`;
  else if (searched?.capped === "found") why = ` · showing the first ${wideCount(search)}: add a word to narrow it`;
  else if (searched?.capped === "scanned") why = " · stopped there: search a folder further down to cover the rest";
  else if (!searched) why = " · stopped before the end";
  return (
    <p class={S3_LINE} role="status">
      {`${wideCount(search)} ${place} · ${read}${why}`}
    </p>
  );
}

function Problem({ listing }: { listing: Listing }) {
  if (listing.error) {
    return (
      <div class={S3_PROBLEM} role="alert">
        <p class={S3_PROBLEM_HEAD}>{`Couldn't list ${listing.uri || "the buckets"}`}</p>
        <p>{listing.explanation}</p>
        <p class={QUIET}>
          <code>{listing.error}</code>
        </p>
      </div>
    );
  }
  if (listing.failure && !listing.entries.length) {
    return (
      <div class={S3_PROBLEM} role="alert">
        <p class={S3_PROBLEM_HEAD}>Couldn't reach the server</p>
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

function emptyWords(listing: Listing, text: string, scope: Scope, search: WideSearch | null): string {
  if (search) {
    if (search.searching) return `Looking for '${text.trim()}' ${scopePlace(listing.uri, scope)}…`;
    return `Nothing matches '${text.trim()}' ${scopePlace(listing.uri, scope)}.`;
  }
  if (!listing.entries.length) return listing.uri ? "This folder is empty." : "These credentials can see no buckets.";
  return text ? `No match ${scopePlace(listing.uri, "here")}.` : "Nothing here of that kind.";
}

interface ListPartProps {
  listing: Listing;
  text: string;
  scope: Scope;
  search: WideSearch | null;
  /** Searching further than this folder, offered when nothing here matches. */
  wider: ScopeChoice | undefined;
  onScope: (scope: Scope) => void;
  list: ListProps;
}

function ListPart({ listing, text, scope, search, wider, onScope, list }: ListPartProps) {
  if (list.entries.length) return <FileList {...list} />;
  const offerWider = Boolean(text.trim() && !search && wider && listing.entries.length);
  return (
    <div class={S3_EMPTY}>
      <p class="tw:m-0">{emptyWords(listing, text, scope, search)}</p>
      {offerWider && wider ? (
        <p class="tw:mt-2.5 tw:mb-0">
          <button type="button" class={GHOST} onClick={() => onScope(wider.scope)}>
            {wider.scope === "bucket" ? "Search the whole bucket" : "Search the subfolders too"}
          </button>
        </p>
      ) : null}
    </div>
  );
}

export function S3Browser({ service, args }: { service: Service; args: Record<string, string> }) {
  const place = placeOf(args);
  const [refreshed, setRefreshed] = useState(0);
  const { listing, listMore, lookUp } = useFolder(place.uri, place.deep, refreshed);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);
  const [scope, setScope] = useState<Scope>("here");

  const [checked, setChecked] = useState<Map<string, BrowsedEntry>>(new Map());

  useEffect(() => {
    setText("");
    setScope("here");
    setChecked(new Map());
  }, [place.uri, place.deep]);

  const scopes = scopeChoices(place.uri, place.deep);
  const root = text.trim() ? scopeRoot(place.uri, scope) : "";
  const { search, stop: stopSearch } = useWideSearch(root, text);
  const lookedUp = useAutoLookUp(text, listing, scope === "here", lookUp);
  const entries = search ? search.entries : (listing?.entries ?? []);
  const isWide = Boolean(search);
  const listPrefix = isWide ? root.replace(/^s3:\/\/[^/]+\//, "") : place.uri.replace(/^s3:\/\/[^/]+\//, "");
  const shown = useMemo(() => {
    const sorted = sortEntries(
      filterEntries(entries, text, kind),
      sorting.column,
      sorting.descending,
      place.deep || isWide,
    );
    return sorting === FIRST_SORT ? rankEntries(sorted, text) : sorted;
  }, [entries, text, kind, sorting, place.deep, isWide]);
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
  const hasFolderPanel = Boolean(bucket && listing && !listing.error && !place.file && !search);

  return (
    <div class={S3_CLASS}>
      <h1 class={SR}>{titleOf(place.uri)}</h1>
      <AddressBar uri={place.uri} deep={place.deep} listing={listing} onRefresh={() => setRefreshed(refreshed + 1)} />
      {listing ? (
        <>
          <Problem listing={listing} />
          {listing.error ? null : (
            <>
              <Search
                text={text}
                kind={kind}
                entries={entries}
                onText={setText}
                onKind={setKind}
                scope={scope}
                scopes={scopes}
                onScope={setScope}
              >
                {search ? null : <ListingLine listing={listing} onMore={listMore} />}
              </Search>
              {search ? <WideLine search={search} uri={place.uri} scope={scope} onStop={stopSearch} /> : null}
              {!search && text.trim() && shown.length ? (
                <p class={S3_LINE} role="status">
                  {`${matches(shown.length)} ${scopePlace(place.uri, "here")}`}
                  {lookedUp ? ` · ${lookedUp}` : ""}
                </p>
              ) : null}
            </>
          )}
        </>
      ) : (
        <p class={S3_LINE} role="status">
          <span class={SPIN} aria-hidden="true" />
          {place.uri ? `Listing ${place.uri}…` : "Listing the buckets…"}
        </p>
      )}
      <div class={`${S3_BODY}${place.file || hasFolderPanel ? " aa-with-file" : ""}`}>
        {listing && !listing.error ? (
          <ListPart
            listing={listing}
            text={text}
            scope={scope}
            search={search}
            wider={scopes.find((each) => each.scope !== "here")}
            onScope={setScope}
            list={{
              entries: shown,
              prefix: listPrefix,
              deep: place.deep || isWide,
              marked: text,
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

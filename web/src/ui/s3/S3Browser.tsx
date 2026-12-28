/**
 * S3's browser: every bucket, then a bucket's folders and files, one level at a time (or everything below a folder
 * with subfolders, a choice in Filters), the file picked shown beside the list, or the folder itself once Info is on. Paste an s3:// path, a bucket's name or a
 * console link to go there. The folder is listed by the server a page at a time and kept here, so searching,
 * sorting and the type chips cost no AWS request; only opening a folder, listing more and reading a file do. The
 * same address with view=analytics looks at the folder whole (analytics/): what takes the space, copies, old versions.
 */

import { Info } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { BrowsedEntry, Service } from "../../api/types";
import { readDenied } from "../../lib/denied";
import { orderFor, scopeFor } from "../../lib/describe";
import {
  browseRoute,
  fileFromUri,
  filterEntries,
  isFolderSearch,
  isSearching,
  lookupWord,
  placeOf,
  rankEntries,
  type Scope,
  type ScopeChoice,
  type SortColumn,
  scopeChoices,
  scopePlace,
  scopeRoot,
  sortEntries,
  totalsOf,
} from "../../lib/folder";
import { type Changes, hasChanges } from "../../lib/folderLook";
import { type Mood, moodOfError } from "../../lib/nim";
import { humanSize } from "../../lib/progress";
import { isAnalytics } from "../../lib/s3Analytics";
import { catalog, folderInfoShown, toggleFolderInfo } from "../../state";
import { AccessNeeded } from "../AccessNeeded";
import { Icon } from "../Icon";
import { GHOST, QUIET, SPIN, SR } from "../look";
import { LiveNim } from "../nim/LiveNim";
import { Nothing } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { AddressBar } from "./AddressBar";
import { LazyAnalytics } from "./analytics/LazyAnalytics";
import { ArrivalPanel, ClipBar, ComingIn, DropVeil } from "./arrivals/ArrivalPanel";
import { landedIn } from "./arrivals/transfers";
import { useArrivals } from "./arrivals/useArrivals";
import { useDescribing } from "./DescribeSearch";
import { FileList, type ListProps, type Sorting } from "./FileList";
import { FilePanel } from "./FilePanel";
import { FolderPanel } from "./FolderPanel";
import { Picks } from "./Picks";
import { SearchBar } from "./SearchBar";
import { LIST_LIMIT, type Listing, useFolder } from "./useFolder";
import { useFolderChanges } from "./useFolderChanges";
import { SEARCH_PAUSE_MS, useWideSearch, type WideSearch } from "./useWideSearch";

const S3_LINE = [
  "aa-s3-line tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-1 tw:mx-0 tw:mb-2 tw:text-muted",
  "tw:text-[.84rem] tw:[.aa-s3-search_&]:mt-0 tw:[.aa-s3-search_&]:mr-0 tw:[.aa-s3-search_&]:mb-0",
  "tw:[.aa-s3-search_&]:ml-auto tw:[.aa-s3-search_&]:text-[.8rem] tw:[.aa-s3-search_&]:justify-end",
  "tw:[.aa-s3-search_&]:text-right",
].join(" ");
const S3_PROBLEM = [
  "aa-s3-problem tw:flex tw:items-center tw:gap-5 tw:mt-2 tw:mx-0 tw:mb-3.5 tw:py-3 tw:px-4 tw:border tw:border-line",
  "tw:rounded-lg tw:bg-surface tw:[&_p]:my-1 tw:[&_p]:mx-0",
].join(" ");
const S3_PROBLEM_HEAD = "aa-s3-problem-head tw:font-semibold";
const S3_EMPTY = [
  "aa-s3-empty tw:p-7 tw:border tw:border-dashed tw:border-line-2 tw:rounded-lg tw:text-muted",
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

const FIRST_SORT: Sorting = { column: "name", descending: false };
const DESCENDING_FIRST = new Set<SortColumn>(["size", "modified"]);

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

function titleOf(uri: string): string {
  if (!uri) return "All buckets";
  return uri.replace(/\/$/, "").split("/").at(-1) || uri;
}

function listedWords(listing: Listing): string {
  const totals = totalsOf(listing.entries);
  if (!listing.crumbs.length || listing.crumbs.length === 1) return count(totals.folders, "bucket");
  const isPartOfIt = totals.folders > 0 && !listing.deep;
  const parts = totals.folders ? [count(totals.folders, "folder")] : [];
  parts.push(count(totals.files, "file"));
  if (totals.files) parts.push(`${humanSize(totals.bytes)}${isPartOfIt ? " at this level" : ""}`);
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

const INFO = [
  "aa-s3-info tw:inline-flex tw:flex-none tw:items-center tw:gap-1.5 tw:h-8 tw:[&]:py-0",
  "tw:[&.aa-pressed]:border-accent tw:[&.aa-pressed]:text-accent tw:[&.aa-pressed]:bg-accent-soft",
].join(" ");

/** Shows the folder's panel beside the list, with a dot when something changed since the last visit. */
function InfoButton({ changes }: { changes: Changes | null | undefined }) {
  const isShown = folderInfoShown.value;
  const isChanged = Boolean(changes && hasChanges(changes));
  return (
    <button
      type="button"
      class={`${GHOST} ${INFO}${isShown ? " aa-pressed" : ""}`}
      aria-pressed={isShown}
      title={`Where this folder's space goes and what changed since your last visit${isChanged ? ": something did" : ""}`}
      onClick={toggleFolderInfo}
    >
      <Icon of={Info} />
      Info
      {isChanged ? <span class="aa-s3-info-dot tw:w-1.5 tw:h-1.5 tw:rounded-full tw:bg-accent" /> : null}
    </button>
  );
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

interface HereProps {
  listing: Listing;
  found: number;
  lookedUp: string;
  onMore: () => void;
}

/** What a search of the folder on screen found, and whether the folder is all listed yet. */
function HereLine({ listing, found, lookedUp, onMore }: HereProps) {
  const head = `${matches(found)} ${scopePlace(listing.uri, "here")}`;
  if (listing.listing) {
    return (
      <p class={S3_LINE} role="status">
        <span class={SPIN} aria-hidden="true" />
        {`${head} so far · listing the rest…`}
      </p>
    );
  }
  if (listing.stopped) {
    return (
      <p class={S3_LINE} role="status">
        {`${head} in the first ${LIST_LIMIT.toLocaleString("en-US")} or so `}
        <button type="button" class={GHOST} onClick={onMore}>
          List more
        </button>
      </p>
    );
  }
  return (
    <p class={S3_LINE} role="status">
      {lookedUp ? `${head} · ${lookedUp}` : head}
    </p>
  );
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
  const checked = `${search.scanned.toLocaleString("en-US")} names checked…`;
  if (search.searching) {
    return (
      <p class={S3_LINE} role="status">
        <span class={SPIN} aria-hidden="true" />
        {search.isAboutFolders
          ? `Counting what each folder ${place} holds · ${checked} `
          : `${wideCount(search)} ${place} so far · ${checked} `}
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
  else if (searched?.capped === "scanned" && search.isAboutFolders)
    why = " · stopped there, so a folder may hold more than was counted: search further down to be sure";
  else if (searched?.capped === "scanned") why = " · stopped there: search a folder further down to cover the rest";
  else if (!searched && search.isAboutFolders) why = " · stopped before every folder was counted, so none is shown";
  else if (!searched) why = " · stopped before the end";
  return (
    <p class={S3_LINE} role="status">
      {`${wideCount(search)} ${place} · ${read}${why}`}
    </p>
  );
}

function Problem({ listing }: { listing: Listing }) {
  if (listing.error) {
    const denied = readDenied(listing.explanation);
    if (denied) {
      const doing = `Couldn't list ${listing.uri || "the buckets"}`;
      return <AccessNeeded denied={{ ...denied, doing }} words={`${listing.error}. ${listing.explanation}`} />;
    }
    return (
      <div class={S3_PROBLEM} role="alert">
        <LiveNim mood={moodOfError(`${listing.error} ${listing.explanation}`)} size={76} />
        <div>
          <p class={S3_PROBLEM_HEAD}>{`Couldn't list ${listing.uri || "the buckets"}`}</p>
          <p>{listing.explanation}</p>
          <p class={QUIET}>
            <code>{listing.error}</code>
          </p>
        </div>
      </div>
    );
  }
  if (listing.failure && !listing.entries.length) {
    return (
      <div class={S3_PROBLEM} role="alert">
        <LiveNim mood="offline" size={76} />
        <div>
          <p class={S3_PROBLEM_HEAD}>Couldn't reach the server</p>
          <p>{listing.failure}</p>
        </div>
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
    if (search.searching && search.isAboutFolders) return "Reading what the folders hold…";
    if (search.searching) return `Looking for '${text.trim()}' ${scopePlace(listing.uri, scope)}…`;
    return `Nothing matches '${text.trim()}' ${scopePlace(listing.uri, scope)}.`;
  }
  if (!listing.uri && isFolderSearch(text)) return "Open a bucket to find its folders by what they hold.";
  if (!listing.entries.length) return listing.uri ? "This folder is empty." : "These credentials can see no buckets.";
  return `No match ${scopePlace(listing.uri, "here")}.`;
}

function emptyMood(listing: Listing, text: string, search: WideSearch | null): Mood {
  if (search?.searching) return "working";
  return text.trim() && (search || listing.entries.length) ? "puzzled" : "empty";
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
  if (listing.failure && !listing.entries.length) return null;
  const hasLookedHere = scope === "here" && !search?.searching;
  const offerWider = Boolean(text.trim() && hasLookedHere && wider && listing.entries.length);
  return (
    <div class={S3_EMPTY}>
      <Nothing mood={emptyMood(listing, text, search)}>{emptyWords(listing, text, scope, search)}</Nothing>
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

/** A folder's list, with the file picked, the folder itself or an upload beside it. */
function FilesView({ service, args }: { service: Service; args: Record<string, string> }) {
  const place = placeOf(args);
  const [refreshed, setRefreshed] = useState(0);
  const { listing, listMore, lookUp } = useFolder(place.uri, place.deep, refreshed);
  const [text, setText] = useState("");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);
  const [scope, setScope] = useState<Scope>("here");

  const [checked, setChecked] = useState<Map<string, BrowsedEntry>>(new Map());

  useEffect(() => {
    setText("");
    setScope("here");
    setChecked(new Map());
  }, [place.uri, place.deep]);

  const scopes = scopeChoices(place.uri, place.deep);
  const describing = useDescribing(place.uri, (described) => {
    setText(described?.search ?? "");
    if (!described?.search) return;
    setScope(scopeFor(described.where, scopes, place.deep));
    const order = orderFor(described.sort);
    if (order) setSorting(order);
  });
  const wantsFolders = isFolderSearch(text);
  const lookIn = wantsFolders && scope === "here" ? "below" : scope;
  const root = text.trim() ? scopeRoot(place.uri, lookIn) : "";
  const isOneLevel = wantsFolders && scope === "here" && !place.deep;
  const { search, stop: stopSearch } = useWideSearch(root, text, isOneLevel);
  const lookedUp = useAutoLookUp(text, listing, scope === "here", lookUp);
  const entries = search ? search.entries : (listing?.entries ?? []);
  const isWide = Boolean(search);
  const listPrefix = isWide ? root.replace(/^s3:\/\/[^/]+\//, "") : place.uri.replace(/^s3:\/\/[^/]+\//, "");
  const shown = useMemo(() => {
    const sorted = sortEntries(filterEntries(entries, text), sorting.column, sorting.descending, place.deep || isWide);
    return sorting === FIRST_SORT ? rankEntries(sorted, text) : sorted;
  }, [entries, text, sorting, place.deep, isWide]);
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
  const canWrite = catalog.value?.uploads ?? false;
  const picks = [...checked.values()];
  const arrivals = useArrivals({
    uri: place.uri,
    checked: canWrite ? picks : [],
    onShow: () => {
      if (place.file) location.hash = browseRoute({ ...place, file: "" });
    },
  });
  const [coming, setComing] = useState<string[]>([]);
  const isArriving = Boolean(arrivals.arriving);
  const comesHere = arrivals.arriving?.kind === "upload" && arrivals.arriving.text === place.uri;
  const landed = landedIn.value;
  useEffect(() => {
    if (landed.at && place.uri && landed.uri.startsWith(place.uri)) setRefreshed((times) => times + 1);
  }, [landed]);
  const canShowFolder = Boolean(bucket && listing && !listing.error && !place.file && !search) && !isArriving;
  const hasFolderPanel = canShowFolder && folderInfoShown.value;

  return (
    <div class={S3_CLASS}>
      <h1 class={SR}>{titleOf(place.uri)}</h1>
      <AddressBar
        uri={place.uri}
        deep={place.deep}
        isAnalytics={false}
        hrefOf={(uri) => browseRoute({ uri, deep: place.deep })}
        consoleUrl={listing?.console ?? ""}
        onRefresh={() => setRefreshed(refreshed + 1)}
        onUpload={arrivals.openUpload}
      />
      {listing ? (
        <>
          <Problem listing={listing} />
          {listing.error ? null : (
            <SearchBar
              text={text}
              entries={entries}
              onText={setText}
              scope={scope}
              scopes={scopes}
              onScope={setScope}
              describing={bucket ? describing : null}
              uri={place.uri}
              subfolders={{
                deep: place.deep,
                oneLevel: browseRoute({ uri: place.uri, deep: false }),
                everything: bucket ? browseRoute({ uri: place.uri, deep: true }) : "",
              }}
            >
              {search ? <WideLine search={search} uri={place.uri} scope={scope} onStop={stopSearch} /> : null}
              {!search && isSearching(text) ? (
                <HereLine listing={listing} found={shown.length} lookedUp={lookedUp} onMore={listMore} />
              ) : null}
              {!search && !isSearching(text) ? <ListingLine listing={listing} onMore={listMore} /> : null}
              {canShowFolder ? <InfoButton changes={changes} /> : null}
            </SearchBar>
          )}
        </>
      ) : (
        <div role="status">
          <Waiting service="s3">{place.uri ? `Listing ${place.uri}…` : "Listing the buckets…"}</Waiting>
        </div>
      )}
      <div class={`${S3_BODY}${place.file || hasFolderPanel || isArriving ? " aa-with-file" : ""}`}>
        {listing && !listing.error ? (
          <div class="tw:min-w-0">
            <ClipBar arrivals={arrivals} uri={place.uri} />
            {comesHere ? <ComingIn names={coming} /> : null}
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
                bar: checked.size ? (
                  <Picks
                    picks={picks}
                    onClear={() => setChecked(new Map())}
                    onCopy={canWrite ? () => arrivals.openCopy(picks, place.uri) : undefined}
                  />
                ) : null,
                picks,
                onDropRows: canWrite ? arrivals.openCopy : undefined,
              }}
            />
          </div>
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
        <ArrivalPanel
          arrivals={arrivals}
          canWrite={canWrite}
          onScreen={place.uri}
          isHidden={Boolean(place.file)}
          onComing={setComing}
        />
      </div>
      {arrivals.isOver ? <DropVeil uri={canWrite ? place.uri : ""} /> : null}
    </div>
  );
}

/** S3's page: a folder's files, or its Analytics (`view=analytics`), under one address bar. */
export function S3Browser(props: { service: Service; args: Record<string, string> }) {
  return isAnalytics(props.args) ? <LazyAnalytics {...props} /> : <FilesView {...props} />;
}

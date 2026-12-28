/**
 * The region's OpenSearch list (#/opensearch/stores, in place of the overview() report): every Serverless collection
 * and every domain, read in two steps so the names show at once and the rest fills in. Over it, what Serverless bills
 * in the region: its idle minimum, what it used lately and the account's limit. A line each: its name and kind, its
 * status in a word or two, what it runs on, who can reach it, when it was made and what it costs. The views, the search
 * and a click on a column header filter and sort in the page. A click shows it at a glance beside the list (‹ › and
 * Esc), from the list alone; its Analyze button reads its indexes only when asked, and lists what to fix. Its name
 * opens its page. Lambda's function list (lambda/FunctionList.tsx) is its model, and they share their look
 * (listLook.ts).
 */

import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, RotateCw, ScanSearch, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type {
  ListedStore,
  StoreListing as Listing,
  ServerlessCapacity,
  StoreListStep,
  StorePage,
} from "../../api/opensearch";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askable, listSays } from "../../lib/onScreen";
import {
  analyzeAddress,
  capacityWords,
  chipCounts,
  createdWords,
  emptyWords,
  FIRST_SORT,
  glanceFacts,
  isWorthALook,
  kindLine,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  ocuWords,
  offeredChips,
  parseRemembered,
  REMEMBER_MOST_CHARS,
  REMEMBERED_KEY,
  type StoreSortColumn,
  type StoreSorting,
  shownStores,
  stepLines,
  storeStatus,
  tookWords,
  typedAddress,
  usedOcus,
} from "../../lib/storeList";
import { DOCUMENTS_TAB, INDEXES_TAB, storePage, storePageForAction } from "../../lib/storePage";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import {
  FL,
  FL_AGAIN,
  FL_ANALYZE,
  FL_ANALYZE_GO,
  FL_ANALYZING,
  FL_BAR,
  FL_BODY,
  FL_CLEAR,
  FL_COL,
  FL_DEEPER,
  FL_EMPTY,
  FL_FACTS,
  FL_FIXES,
  FL_HEAD,
  FL_LINE,
  FL_NAME,
  FL_NUM,
  FL_OPEN,
  FL_PANEL,
  FL_ROW,
  FL_ROWS,
  FL_RT,
  FL_SEARCH,
  FL_STATUS,
  FL_STATUS_DOT,
  FL_STEP,
  FL_STEP_DOT,
  FL_STEPS,
  FL_TABLE,
  FL_TOP,
  FL_VIEWS,
  FL_WHO,
  LINK_BUTTON,
  SKEL,
} from "../listLook";
import { B_NOTE, GHOST, HEAD, QUIET, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { SmallTrouble } from "../nim/Said";
import { METER } from "../overview/Parts";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

/** The list read this session, kept so coming back to the page shows it at once. */
let kept: Listing | null = null;

/** The look's column class each column takes: what it runs on and who reaches it sit where Lambda's calls and errors do. */
const COLUMN_CLASS: Record<StoreSortColumn, string> = {
  name: "name",
  problems: "problems",
  size: "calls",
  reach: "errors",
  created: "duration",
  cost: "cost",
};

const COLUMNS: { column: StoreSortColumn; label: string; title: string }[] = [
  { column: "name", label: "Name", title: "Sort by name" },
  { column: "problems", label: "Status", title: "Problems first: open or failed, then the most warnings" },
  { column: "size", label: "Runs on", title: "Sort by its data nodes, or the OCUs Serverless bills at least" },
  { column: "reach", label: "Reached", title: "Sort by who can reach it" },
  { column: "created", label: "Made", title: "Sort by when it was made (AWS doesn't say for domains)" },
  { column: "cost", label: "$ / month", title: "Sort by what it costs, at least" },
];

function columnClass(column: StoreSortColumn): string {
  return `aa-fl-c-${COLUMN_CLASS[column]}`;
}

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: StoreListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<StoreListStep, number>>;
  startedAt: number;
}

function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** The list from an earlier visit, kept in this browser; null when there's none (or storage is off). */
function remembered(): Listing | null {
  try {
    return parseRemembered(localStorage.getItem(REMEMBERED_KEY));
  } catch {
    return null;
  }
}

/** Keeps a list read whole for the next visit, unless it's too big to keep or storage is off. */
function remember(listing: Listing): void {
  try {
    const text = JSON.stringify(listing);
    if (text.length <= REMEMBER_MOST_CHARS) localStorage.setItem(REMEMBERED_KEY, text);
  } catch {
    // A full or blocked storage only means the next visit reads from the start.
  }
}

/**
 * The list, read step by step: each answer replaces the one before, and is kept for the session. A first visit this
 * session starts from the list kept from the last visit, if there's one, shown until the first step comes back.
 */
function useStoreList(refreshed: number): Reading {
  const [reading, setReading] = useState<Reading>(() => ({
    listing: kept ?? remembered(),
    step: "list",
    error: "",
    isRemembered: !kept,
    took: {},
    startedAt: Date.now(),
  }));

  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      const inSession = refresh ? null : kept;
      let listing = inSession ?? remembered();
      let isRemembered = !inSession && listing !== null;
      let step: StoreListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<StoreListStep, number>> = {};
      let startedAt = Date.now();
      setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      while (step && isCurrent) {
        try {
          listing = await api<Listing>(listAddress(step, refresh && step === "list"));
        } catch (problem) {
          if (isCurrent) setReading({ listing, step, error: messageOf(problem), isRemembered, took, startedAt });
          return;
        }
        if (!isCurrent) return;
        took[step] = Date.now() - startedAt;
        startedAt = Date.now();
        isRemembered = false;
        kept = listing;
        step = nextStep(listing);
        if (!step) remember(listing);
        setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [refreshed]);

  return reading;
}

const TICK_MS = 200;

/** Milliseconds since `since`, counted up while the component shows. */
function useSeconds(since: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [since]);
  return Math.max(0, now - since);
}

function count(value: number, word: string): string {
  return `${value.toLocaleString("en-US")} ${word}${value === 1 ? "" : "s"}`;
}

/** '3 collections · 3 domains', whichever there are. */
function storesWords(listing: Listing): string {
  const collections = listing.stores.filter((store) => store.kind === "collection").length;
  const domains = listing.stores.length - collections;
  return [collections ? count(collections, "collection") : "", domains ? count(domains, "domain") : ""]
    .filter(Boolean)
    .join(" · ");
}

function StepMark({ state }: { state: string }) {
  if (state === "done") return <Icon of={Check} />;
  if (state === "failed") return <Icon of={CircleAlert} />;
  if (state === "reading") return <span class={SPIN} aria-hidden="true" />;
  return <span class={FL_STEP_DOT} aria-hidden="true" />;
}

/** The two steps the list is read in, each read, being read (with its seconds) or still to come. */
function Steps({ reading }: { reading: Reading }) {
  const { listing, step, error, took, startedAt } = reading;
  const done = reading.isRemembered ? [] : (listing?.steps ?? []);
  const elapsed = useSeconds(startedAt);
  return (
    <ol class={FL_STEPS} aria-label="Reading the list">
      {stepLines(done, step, Boolean(error)).map((line) => {
        const spent = took[line.step];
        let time = "";
        if (spent !== undefined) time = tookWords(spent);
        else if (line.state === "reading") time = tookWords(elapsed);
        return (
          <li key={line.step} class={`${FL_STEP} aa-fl-step-${line.state}`} title={line.title}>
            <StepMark state={line.state} />
            <span class={line.state === "reading" ? SHINE : undefined}>{line.label}</span>
            {time ? (
              <span class="aa-fl-step-time tw:text-muted tw:[font-variant-numeric:tabular-nums] tw:text-[.72rem]">
                {time}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step, error, isRemembered } = reading;
  if (error) {
    return (
      <SmallTrouble class={FL_LINE}>
        {`Couldn't read ${step === "list" || !listing ? "the collections and domains" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? storesWords(listing) : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.stores.filter(isWorthALook).length;
  return (
    <p class={FL_LINE}>
      <span>{storesWords(listing)}</span>
      <span>{listing.region}</span>
      {worth ? (
        <span class="aa-fl-worth tw:text-bad tw:font-medium">{`${worth} worth a look`}</span>
      ) : (
        <span>nothing to fix</span>
      )}
      <span>{`read ${readAgo(listing.read_at)}`}</span>
    </p>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={FL_HEAD}>
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`${FL_COL} ${columnClass(column)}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={FL_ROW} style={{ "--aa-row": row }}>
            <span class={FL_WHO}>
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span
                class={`${SKEL} ${SHEEN} aa-skel-thin tw:[.aa-fl-who_&:is(html_*)]:h-2 tw:[.aa-fl-who_&]:opacity-70`}
                style={{ width: `${25 + ((row * 23) % 20)}%` }}
              />
            </span>
            {COLUMNS.slice(1).map(({ column }) => (
              <span key={column} class={`${SKEL} ${SHEEN} ${columnClass(column)}`} />
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Notes({ listing }: { listing: Listing }) {
  if (!listing.notes.length) return null;
  return (
    <ul class="aa-fl-notes tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5">
      {listing.notes.map((note) => (
        <li key={note.message} class={`${B_NOTE} aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </li>
      ))}
    </ul>
  );
}

interface ViewsProps {
  stores: ListedStore[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
  onEnter: () => void;
}

function SearchAndViews({ stores, chip, text, onChip, onText, onEnter }: ViewsProps) {
  const counts = chipCounts(stores);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-ol-find">
        Search the collections and domains
      </label>
      <input
        id="aa-ol-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find one by name, kind or who can reach it, or type an address: https://…"
        onInput={(event) => onText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onEnter();
        }}
      />
      <fieldset class={`${SEG} ${FL_VIEWS}`} aria-label="Show">
        {offered.map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === chip ? "aa-on" : ""}
            aria-pressed={each.key === chip}
            onClick={() => onChip(each.key)}
          >
            {each.label}
            <span class="aa-fl-view-count tw:text-[.75rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
              {counts[each.key] ?? 0}
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

interface HeaderProps {
  sorting: StoreSorting;
  onSort: (column: StoreSortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  return (
    <div class={FL_HEAD}>
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? "↓" : "↑") : "";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} ${columnClass(column)}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow} ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

/** Its status as a pill: a dot and a word or two, coloured by how bad it is. */
function StatusPill({ store }: { store: ListedStore }) {
  const status = storeStatus(store);
  return (
    <span class={`${FL_STATUS} aa-tone-${status.tone || "unread"}`} title={store.why || undefined}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {status.label}
    </span>
  );
}

interface RowProps {
  store: ListedStore;
  isOpen: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
  onOpen: () => void;
}

function Row({ store, isOpen, arrivingAt, onOpen }: RowProps) {
  return (
    <li
      {...askable("store", store.name)}
      class={`${FL_ROW}${isOpen ? " aa-on" : ""}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <button
        type="button"
        class={FL_OPEN}
        aria-expanded={isOpen}
        aria-label={`${store.name}: ${storeStatus(store).label}`}
        onClick={onOpen}
      />
      <span class={FL_WHO}>
        <span class={FL_NAME}>
          <a href={storePage(store.ref)}>{store.name}</a>
        </span>
        <span class={`${FL_RT}${store.describe_error ? " aa-tone-bad" : ""}`}>{kindLine(store)}</span>
      </span>
      <span class="aa-fl-c-problems">
        <StatusPill store={store} />
      </span>
      {store.is_described ? (
        <>
          <span class={`${FL_NUM} ${columnClass("size")}`}>{store.runs_on || "—"}</span>
          <span class={`${FL_NUM} ${columnClass("reach")}`}>{store.reach || "—"}</span>
          <span class={`${FL_NUM} ${columnClass("created")}`}>{createdWords(store)}</span>
          <span class={`${FL_NUM} ${columnClass("cost")}`} title={store.cost_note || undefined}>
            {monthlyMoney(store.monthly_cost)}
          </span>
        </>
      ) : (
        COLUMNS.slice(2).map(({ column }) => <span key={column} class={`${SKEL} ${SHEEN} ${columnClass(column)}`} />)
      )}
    </li>
  );
}

/** Where a finding's link goes: the place its first call names, else the store's page. */
function findingTarget(store: ListedStore, finding: StorePage["findings"][number]): string {
  for (const action of finding.actions) {
    const target = storePageForAction(action, { store: store.ref, index: "" });
    if (target) return target;
  }
  return storePage(store.ref);
}

/**
 * Analyze: nothing is read until it's pressed. Then its page's Overview, its indexes and their vectors included, and
 * what's worth fixing, a line each, linking to the tab that shows it. Kept for the session, so the same one analyzed
 * again shows at once.
 */
function Analysis({ store }: { store: ListedStore }) {
  const [isAsked, setAsked] = useState(false);
  const read = useRead<StorePage>(isAsked ? analyzeAddress(store.ref) : null);
  if (!isAsked) {
    return (
      <div class={FL_ANALYZE}>
        <button type="button" class={FL_ANALYZE_GO} onClick={() => setAsked(true)}>
          <Icon of={ScanSearch} />
          Analyze
        </button>
        <a class={GHOST} href={storePage(store.ref, INDEXES_TAB)}>
          Indexes
        </a>
        <a class={GHOST} href={storePage(store.ref, DOCUMENTS_TAB)}>
          Documents
        </a>
        <p class="aa-fl-hint tw:[flex-basis:100%] tw:mt-0.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.8rem]">
          Reads its indexes and counts the documents without a vector, then says what's worth fixing.
        </p>
      </div>
    );
  }
  if (read.reading || (!read.data && !read.error)) {
    return (
      <div class={FL_ANALYZING} role="status">
        <span class={FL_BAR} aria-hidden="true" />
        <span>Reading its indexes and their vectors…</span>
      </div>
    );
  }
  if (read.error || !read.data) {
    return (
      <div class={FL_ANALYZING}>
        <SmallTrouble class={FL_LINE}>{`Couldn't analyze it: ${read.error}`}</SmallTrouble>
        <button type="button" class={GHOST} onClick={read.readAgain}>
          Try again
        </button>
      </div>
    );
  }
  const findings = read.data.findings.filter((finding) => finding.level === "warn");
  return (
    <section class={FL_FIXES} aria-label="What to fix">
      <div class="aa-fl-fixes-head tw:flex tw:items-baseline tw:justify-between tw:gap-2.5 tw:mb-1">
        <h3>{findings.length ? `${count(findings.length, "thing")} worth fixing` : "Nothing to fix"}</h3>
        <button type="button" class={LINK_BUTTON} onClick={read.readAgain}>
          Check again
        </button>
      </div>
      {findings.length ? (
        <ul>
          {findings.map((finding) => (
            <li key={finding.message}>
              <a href={findingTarget(store, finding)}>
                <span class={`${FL_STATUS_DOT} aa-tone-warn`} aria-hidden="true" />
                <span class="aa-fl-fix-text tw:flex-1 tw:min-w-0">
                  <Prose parts={finding.headline} />
                </span>
                <Icon of={ChevronRight} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class={FL_CLEAR}>
          <Icon of={Check} />
          {read.data.unread.length
            ? "Its settings show nothing worth fixing. Its indexes can't be read from here."
            : "Its settings and indexes show nothing worth fixing."}
        </p>
      )}
      <a class={FL_DEEPER} href={storePage(store.ref)}>
        See the full analysis
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

/** The collections it shares its OCUs with, and so its cost. */
function Shares({ store }: { store: ListedStore }) {
  if (!store.shares_with.length) return null;
  return (
    <p class="aa-fl-callers tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:text-[.85rem]">
      <span class="aa-fl-callers-label tw:text-muted tw:mr-1">Shares its cost with</span>
      {store.shares_with.map((name) => (
        <a
          key={name}
          class="aa-fl-caller tw:py-0.5 tw:px-[9px] tw:rounded-lg tw:bg-paper-2 tw:font-mono tw:text-[.8rem]"
          href={storePage(name)}
        >
          {name}
        </a>
      ))}
    </p>
  );
}

const PERCENT = 100;
const CAPACITY = [
  "aa-ol-capacity tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_28px] tw:py-3 tw:px-4 tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:text-[.86rem]",
].join(" ");

/** What Serverless bills in the region: its minimum and what it used against the account's limit, and a month's cost. */
function Capacity({ capacity }: { capacity: ServerlessCapacity }) {
  const used = usedOcus(capacity);
  const billed = Math.max(capacity.minimum, used ?? 0);
  const full = capacity.limit ?? billed;
  const share = (ocus: number) => `${Math.min(PERCENT, (ocus / full) * PERCENT)}%`;
  return (
    <section class={CAPACITY} aria-label="Serverless capacity">
      <div>
        <strong class="tw:block tw:text-[1.15rem] tw:font-semibold">{`${monthlyMoney(capacity.monthly)} a month`}</strong>
        <span class="tw:text-muted tw:text-[.8rem]">Serverless, estimate, storage not included</span>
      </div>
      <div class="tw:flex-1 tw:min-w-72">
        <div class="tw:flex tw:justify-between tw:gap-3">
          <span>{`${ocuWords(billed)} OCU billed`}</span>
          <span class="tw:text-muted">
            {capacity.limit === null ? "limit not known" : `limit ${ocuWords(capacity.limit)} OCU`}
          </span>
        </div>
        <div class={`${METER} tw:relative`} aria-hidden="true">
          <i class="tw:absolute tw:inset-y-0 tw:left-0 tw:bg-accent-soft" style={{ width: share(billed) }} />
          <i class="tw:absolute tw:inset-y-0 tw:left-0 tw:bg-accent" style={{ width: share(capacity.minimum) }} />
        </div>
        <p class="tw:m-0 tw:mt-1 tw:text-muted tw:text-[.8rem]">{capacityWords(capacity)}</p>
      </div>
    </section>
  );
}

interface PanelProps {
  store: ListedStore;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function StorePanel({ store, place, total, onStep, onClose }: PanelProps) {
  useEscape(onClose);
  const summary = store.headline || store.describe_error || store.description || kindLine(store);
  return (
    <aside class={FL_PANEL} aria-label={`${store.name} at a glance`}>
      <div class="aa-fl-panel-bar tw:flex tw:items-center tw:gap-1.5 tw:mt-0 tw:-mx-2 tw:-mb-1.5">
        <button
          type="button"
          class={GHOST}
          disabled={place <= 0}
          onClick={() => onStep(-1)}
          title="The one above"
          aria-label="The one above"
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <span class={QUIET}>{`${place + 1} of ${total}`}</span>
        <button
          type="button"
          class={GHOST}
          disabled={place >= total - 1}
          onClick={() => onStep(1)}
          title="The one below"
          aria-label="The one below"
        >
          <Icon of={ChevronRight} alone />
        </button>
        <span class="tw:flex-1" />
        <button type="button" class={GHOST} onClick={onClose} title="Close (Esc)" aria-label="Close">
          <Icon of={X} alone />
        </button>
      </div>
      <div class="aa-fl-panel-title tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_12px]">
        <h2>
          <a href={storePage(store.ref)}>{store.name}</a>
        </h2>
        <StatusPill store={store} />
      </div>
      <p class="aa-fl-summary tw:-mt-1.5 tw:mx-0 tw:mb-0 tw:text-muted tw:leading-[1.55]">{summary}</p>
      <dl class={FL_FACTS}>
        {glanceFacts(store).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {store.cost_note ? <p class={`${QUIET} tw:m-0 tw:text-[.8rem]`}>{`Cost: ${store.cost_note}.`}</p> : null}
      <Shares store={store} />
      <Analysis key={store.id} store={store} />
    </aside>
  );
}

export function StoreList({ service }: { service: Service; args: Record<string, string> }) {
  const [refreshed, setRefreshed] = useState(0);
  const reading = useStoreList(refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<StoreSorting>(FIRST_SORT);
  const [picked, setPicked] = useState("");
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const stores = listing?.stores ?? [];
  const shown = useMemo(() => shownStores(stores, { chip, text, sorting }), [stores, chip, text, sorting]);
  useSays(listSays(stores, "collections and domains"));
  const place = shown.findIndex((store) => store.id === picked);
  const open = shown[place];
  const openTyped = () => {
    const address = typedAddress(text);
    if (address) location.hash = storePage(address);
  };
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;
  const bodyClass = `${FL_BODY}${open ? " aa-with-panel" : ""}${isStale ? " aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}`;

  return (
    <div class={FL}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Collections and domains" />
          <h1>Collections and domains</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <button
            type="button"
            class={`${GHOST} ${FL_AGAIN}${isReading ? " aa-on" : ""}`}
            disabled={isReading}
            onClick={() => setRefreshed(refreshed + 1)}
          >
            <Icon of={RotateCw} />
            {isReading ? "Reading" : "Read again"}
          </button>
        </div>
      </div>
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          {listing.capacity ? <Capacity capacity={listing.capacity} /> : null}
          {listing.stores.length ? (
            <SearchAndViews
              stores={stores}
              chip={chip}
              text={text}
              onChip={setChip}
              onText={setText}
              onEnter={openTyped}
            />
          ) : null}
          <div class={bodyClass}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class={FL_ROWS} aria-label="Collections and domains">
                  {shown.map((store, position) => (
                    <Row
                      key={store.id}
                      store={store}
                      isOpen={store.id === picked}
                      arrivingAt={isArriving ? position : null}
                      onOpen={() => setPicked(store.id === picked ? "" : store.id)}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="opensearch">
                    {typedAddress(text) ? "Press Enter to open that address." : emptyWords(listing, text, chip)}
                  </Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
              </div>
            )}
            {open ? (
              <StorePanel
                store={open}
                place={place}
                total={shown.length}
                onStep={(step) => setPicked(shown[place + step]?.id ?? picked)}
                onClose={() => setPicked("")}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

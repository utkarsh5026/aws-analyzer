/**
 * The region's DynamoDB tables (#/dynamodb, all DynamoDB has here besides a table's own page), read in two steps so the
 * list shows at once and fills in: every table with its keys, size and settings, then its last day in CloudWatch. A
 * banner leads with the worst problem and the button to its table. A line each: its name and key, its status with why,
 * its items, its reads and writes an hour, how it's billed and its cost a month. The views, the search and a click on a
 * column header filter and sort in the page, without asking again; a click on a line opens the table's page. The VPC
 * list (vpc/VpcList.tsx) is its model, and they share their look (listLook.ts).
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ListedTable, TableListing as Listing, TableListStep } from "../../api/tableList";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, isUsual, windowKey } from "../../lib/dayWindow";
import { askable, listSays } from "../../lib/onScreen";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import {
  bannerTarget,
  billingWords,
  chipCounts,
  emptyWords,
  FIRST_SORT,
  hourHeights,
  isWorthALook,
  keyWords,
  leadingTable,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  REMEMBER_MOST_CHARS,
  REMEMBERED_KEY,
  shownTables,
  stepLines,
  TABLE_LIST_PAGE,
  type TableSortColumn,
  type TableSorting,
  tookWords,
  trafficWords,
} from "../../lib/tableList";
import { DAY_LIMITS, DYNAMODB, shortWindow, tablePage } from "../../lib/tablePage";
import { useSays } from "../agent/onScreen";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { ListFrame, useColumnLabel, useInWindow } from "../ListFrame";
import {
  FL_AGAIN,
  FL_COL,
  FL_EMPTY,
  FL_LINE,
  FL_NAME,
  FL_NUM,
  FL_OPEN,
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
  SKEL,
} from "../listLook";
import { B_NOTE, CRUMBS, GHOST, HEAD, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { SmallTrouble } from "../nim/Said";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { WatchLineButton } from "../watch/WatchButton";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the table, its status, its items, its reads and writes, how it's billed and the cost. */
const TL_GRID = [
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1fr)_12em_7em_12.5em_9em_5.5em]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_12em_5em_12.5em_5.5em]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(6)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(5)]:hidden",
].join(" ");
const TL_HEAD = `aa-tl-head ${TL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const TL_ROW = [
  `aa-tl-row ${TL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const TL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const TL_BANNER = [
  "aa-tl-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5 tw:border-y tw:border-line-2",
  "tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
  "tw:[&.aa-tone-bad_>_svg]:text-bad tw:[&.aa-tone-warn_>_svg]:text-warn",
].join(" ");
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";

const COLUMNS: { column: TableSortColumn; label: string; title: string; align: string }[] = [
  { column: "name", label: "Table", title: "Sort by name", align: LEFT },
  { column: "problems", label: "Status", title: "Problems first: throttled, then the most warnings", align: LEFT },
  { column: "items", label: "Items", title: "Sort by how many items it holds", align: RIGHT },
  { column: "traffic", label: "Reads and writes", title: "Sort by the units read and written", align: LEFT },
  { column: "billing", label: "Billing", title: "Sort by how close it came to its capacity", align: LEFT },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost", align: RIGHT },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: TableListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<TableListStep, number>>;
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
function useTableList(days: DayWindow, refreshed: number): Reading {
  const key = windowKey(days);
  const atFirst = () => (isUsual(days, DAY_LIMITS) ? remembered() : null);
  const [reading, setReading] = useState<Reading>(() => ({
    listing: kept.get(key) ?? atFirst(),
    step: "list",
    error: "",
    isRemembered: !kept.has(key),
    took: {},
    startedAt: Date.now(),
  }));

  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      const inSession = refresh ? null : (kept.get(key) ?? null);
      let listing = inSession ?? atFirst();
      let isRemembered = !inSession && listing !== null;
      let step: TableListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<TableListStep, number>> = {};
      let startedAt = Date.now();
      setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      while (step && isCurrent) {
        try {
          listing = await api<Listing>(listAddress(step, refresh && step === "list", days));
        } catch (problem) {
          if (isCurrent) setReading({ listing, step, error: messageOf(problem), isRemembered, took, startedAt });
          return;
        }
        if (!isCurrent) return;
        took[step] = Date.now() - startedAt;
        startedAt = Date.now();
        isRemembered = false;
        kept.set(key, listing);
        step = nextStep(listing);
        if (!step && isUsual(days, DAY_LIMITS)) remember(listing);
        setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [key, refreshed]);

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
        {`Couldn't read ${step === "list" || !listing ? "the tables" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? count(listing.tables.length, "table") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.tables.filter(isWorthALook).length;
  const bill = listing.tables.reduce((sum, table) => sum + table.monthly_cost, 0);
  const metrics = listing.metrics_read ? `${count(listing.metrics_read, "CloudWatch metric")} read, no item was` : "";
  return (
    <p class={FL_LINE} title={metrics}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.tables.length, "table")}</b>
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>{`about ${monthlyMoney(bill)} a month`}</span>
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to where it's fixed. */
function Banner({ tables }: { tables: ListedTable[] }) {
  const inWindow = useInWindow();
  const leading = leadingTable(tables);
  const warning = leading?.findings.find((finding) => finding.message.startsWith(leading.headline));
  if (!leading || !warning) return null;
  const meaning = warning.points[0];
  return (
    <div class={`${TL_BANNER} aa-tone-${leading.tone === "bad" ? "bad" : "warn"} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          <span class="tw:font-mono">{leading.name}</span>
          {": "}
          <Prose parts={warning.headline} />
        </b>
        {". "}
        {meaning ? <Prose parts={meaning} /> : null}
      </p>
      <a class={GHOST} href={inWindow(bannerTarget(leading))}>
        {`Open ${leading.name}`}
      </a>
    </div>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  const labelOf = useColumnLabel("traffic", shortWindow);
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={TL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {labelOf(column, label)}
          </span>
        ))}
      </div>
      <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={TL_ROW}>
            <span class={FL_WHO}>
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${30 + ((row * 17) % 35)}%` }} />
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${15 + ((row * 23) % 20)}%` }} />
            </span>
            {COLUMNS.slice(1).map(({ column }) => (
              <span key={column} class={`${SKEL} ${SHEEN}`} />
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
  tables: ListedTable[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ tables, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(tables);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-tl-find">
        Search the tables
      </label>
      <input
        id="aa-tl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a table: name, key, index…"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class={`${SEG} ${FL_VIEWS}`} aria-label="Show">
        {offeredChips(counts, chip).map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === chip ? "aa-on" : ""}
            aria-pressed={each.key === chip}
            onClick={() => onChip(each.key)}
          >
            {each.label}
            <span
              class={`aa-fl-view-count tw:text-[.75rem] tw:[font-variant-numeric:tabular-nums] ${
                each.tone === "bad" ? "tw:text-bad" : "tw:text-muted"
              }`}
            >
              {counts[each.key] ?? 0}
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

function Header({ sorting, onSort }: { sorting: TableSorting; onSort: (column: TableSortColumn) => void }) {
  const labelOf = useColumnLabel("traffic", shortWindow);
  return (
    <div class={TL_HEAD}>
      {COLUMNS.map(({ column, label, title, align }) => {
        const isSorted = sorting.column === column;
        const arrow = sorting.descending ? "↓" : "↑";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} ${align}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow} ${labelOf(column, label)}` : labelOf(column, label)}
          </button>
        );
      })}
    </div>
  );
}

function Who({ table }: { table: ListedTable }) {
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-tl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {table.name}
        </span>
        <WatchLineButton href={tablePage(table.name)} />
      </span>
      <span class="tw:mt-1 tw:text-[.78rem] tw:text-muted tw:truncate" title={table.indexes.join(", ")}>
        {keyWords(table)}
      </span>
    </span>
  );
}

function StatusPill({ table }: { table: ListedTable }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${table.tone || "none"}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {table.status}
      </span>
      {table.why ? <span class={TL_SMALL}>{table.why}</span> : null}
    </span>
  );
}

function Items({ table }: { table: ListedTable }) {
  return (
    <span class={`${FL_NUM} tw:leading-tight`}>
      {table.items === null ? "—" : table.items.toLocaleString("en-US")}
      {table.size_bytes ? (
        <span class="tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted">{humanSize(table.size_bytes)}</span>
      ) : null}
    </span>
  );
}

const SPARK_WIDTH = 92;
const SPARK_HEIGHT = 24;
const SPARK_GAP = 1;
const LEAST_BAR = 1;

/** Its reads and writes an hour, the busiest hour full height, and the units in all. */
function Traffic({ table }: { table: ListedTable }) {
  const heights = hourHeights(table.trend);
  if (!heights.length) return <span class="tw:text-muted tw:text-[.82rem]">{trafficWords(table)}</span>;
  const width = (SPARK_WIDTH - SPARK_GAP * (heights.length - 1)) / heights.length;
  return (
    <span class="tw:flex tw:items-center tw:gap-2.5">
      <svg
        class="aa-tl-spark tw:block tw:w-[92px] tw:h-6 tw:flex-none"
        viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
        aria-hidden="true"
      >
        {heights.map((share, hour) => {
          const height = Math.max(share * SPARK_HEIGHT, LEAST_BAR);
          const left = hour * (width + SPARK_GAP);
          return (
            <rect key={hour} class="tw:fill-line-2" x={left} y={SPARK_HEIGHT - height} width={width} height={height} />
          );
        })}
      </svg>
      <span class="tw:text-[.8rem] tw:leading-tight tw:[font-variant-numeric:tabular-nums]">{trafficWords(table)}</span>
    </span>
  );
}

function Billing({ table }: { table: ListedTable }) {
  const { label, detail, isTight } = billingWords(table);
  return (
    <span class="tw:text-[.84rem]">
      {label}
      {detail ? <span class={`${TL_SMALL}${isTight ? " tw:[&]:text-warn" : ""}`}>{detail}</span> : null}
    </span>
  );
}

interface RowProps {
  table: ListedTable;
  /** Whether the last day's numbers have been read yet. */
  hasNumbers: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ table, hasNumbers, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  return (
    <li
      {...askable("table", table.name)}
      class={`${TL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(tablePage(table.name))}>
        <span class={SR}>{`${table.name}: ${table.status}`}</span>
      </a>
      <Who table={table} />
      <StatusPill table={table} />
      <Items table={table} />
      {hasNumbers ? <Traffic table={table} /> : <span class={`${SKEL} ${SHEEN}`} />}
      <Billing table={table} />
      {hasNumbers ? (
        <span class={FL_NUM}>{monthlyMoney(table.monthly_cost)}</span>
      ) : (
        <span class={`${SKEL} ${SHEEN}`} />
      )}
    </li>
  );
}

export function TableList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useTableList(days, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<TableSorting>(FIRST_SORT);
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const tables = listing?.tables ?? [];
  const shown = useMemo(() => shownTables(tables, { chip, text, sorting }), [tables, chip, text, sorting]);
  useSays(listSays(tables, "tables"));
  const hasNumbers = Boolean(listing?.steps.includes("numbers"));
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;

  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <p class={CRUMBS}>
            <a href="#/">Services</a>
            {` › ${service.title}`}
          </p>
          <h1 class="tw:flex tw:items-center tw:gap-2.5">
            <ServiceIcon service={service} />
            Tables
          </h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="table-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(DYNAMODB, TABLE_LIST_PAGE, window)}
          />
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
      <PastDays days={days} />
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <Banner tables={tables} />
          {tables.length ? (
            <SearchAndViews tables={tables} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={isStale ? "aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none" aria-label="Tables">
                  {shown.map((item, position) => (
                    <Row
                      key={item.name}
                      table={item}
                      hasNumbers={hasNumbers || Boolean(reading.error)}
                      arrivingAt={isArriving ? position : null}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="dynamodb">{emptyWords(listing, text, chip)}</Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
              </div>
            )}
          </div>
          {tables.length ? (
            <p class="tw:m-0 tw:text-[.8rem] tw:text-muted">
              {`Read ${readAgo(listing.read_at)} · items and sizes are DynamoDB's own counts, refreshed about every 6 hours · ${listing.region}`}
            </p>
          ) : null}
        </>
      ) : null}
    </ListFrame>
  );
}

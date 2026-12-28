/**
 * The region's RDS and Aurora databases (#/rds), instances and clusters in one list, read in two steps so it shows at once
 * and fills in (what there is, then a week of their CloudWatch numbers). It opens with
 * what runs out next (RunningOut.tsx). A line each: its name, engine and size, its status with why, how much it uses of
 * each limit, and its cost a month. The Redshift list (redshift/WarehouseList.tsx) is its model.
 */

import { Check, CircleAlert, RotateCw } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { DatabaseListStep, ListedDatabase, DatabaseListing as Listing } from "../../api/rds";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, lastDays, windowKey } from "../../lib/dayWindow";
import { askable, listSays } from "../../lib/onScreen";
import { DATABASE_LIST_PAGE, DAY_LIMITS, databasePage, RDS } from "../../lib/rds";
import {
  chipCounts,
  type DatabaseSortColumn,
  type DatabaseSorting,
  emptyWords,
  FIRST_SORT,
  isWorthALook,
  type LimitColumn,
  limitIn,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  setupWords,
  shownDatabases,
  stepLines,
  tookWords,
} from "../../lib/rdsList";
import { shareWords } from "../../lib/redshift";
import { routeFor } from "../../lib/route";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { ListFrame, useInWindow } from "../ListFrame";
import {
  FL_AGAIN,
  FL_COL,
  FL_EMPTY,
  FL_LINE,
  FL_NAME,
  FL_NUM,
  FL_OPEN,
  FL_ROWS,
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
import { B_NOTE, GHOST, HEAD, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { Trouble } from "../nim/Said";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { RunningOut } from "./RunningOut";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's columns: the database, its status, how much of each limit it uses, and the cost. */
const DL_GRID = [
  "tw:grid tw:items-center tw:gap-x-5 tw:px-5 tw:text-[.88rem] tw:grid-cols-[minmax(0,1fr)_11.5rem_repeat(5,5rem)_4.5rem]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_10.5rem_repeat(4,4.7rem)_4.5rem]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(8)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(7)]:hidden",
].join(" ");
const DL_HEAD = `aa-dbl-head ${DL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const DL_ROW = [
  `aa-dbl-row ${DL_GRID} tw:relative tw:min-h-19 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const DL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const DL_BAR = [
  "aa-dbl-bar tw:relative tw:block tw:h-1.5 tw:mt-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden",
  "tw:[&_i]:absolute tw:[&_i]:inset-y-0 tw:[&_i]:left-0 tw:[&_i]:rounded-[3px] tw:[&_i]:bg-line-2",
  "tw:[&.aa-tone-bad_i]:bg-bad tw:[&.aa-tone-warn_i]:bg-warn",
].join(" ");
const DL_FOOT = "aa-dbl-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";
const FULL = 100;

const COLUMNS: { column: DatabaseSortColumn; label: string; title: string; align: string }[] = [
  { column: "name", label: "Database", title: "Sort by name", align: LEFT },
  {
    column: "problems",
    label: "Status",
    title: "Problems first: what's down or about to run out, then what's strained or unused",
    align: LEFT,
  },
  { column: "storage", label: "Storage", title: "How full its disk is. An Aurora one grows by itself", align: LEFT },
  { column: "connections", label: "Connections", title: "The most open at once, of what it allows", align: LEFT },
  { column: "memory", label: "Memory", title: "How much it uses when it's busiest", align: LEFT },
  { column: "cpu", label: "CPU", title: "In its busiest hours. For Serverless, the capacity it may use", align: LEFT },
  {
    column: "speed",
    label: "Disk speed",
    title: "Reads and writes a second, of the most its disk may do",
    align: LEFT,
  },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost", align: RIGHT },
];
const LIMIT_COLUMNS: LimitColumn[] = ["storage", "connections", "memory", "cpu", "speed"];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: DatabaseListStep | null;
  error: string;
  took: Partial<Record<DatabaseListStep, number>>;
}

/** The list, read step by step: each answer replaces the one before, and is kept for the session. */
function useDatabases(days: DayWindow, refreshed: number): Reading {
  const key = windowKey(days);
  const [reading, setReading] = useState<Reading>({
    listing: kept.get(key) ?? null,
    step: "list",
    error: "",
    took: {},
  });
  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      let listing = kept.get(key) ?? null;
      let step: DatabaseListStep | null = listing && !refresh ? nextStep(listing) : "list";
      let took: Partial<Record<DatabaseListStep, number>> = {};
      setReading({ listing, step, error: "", took });
      while (step && isCurrent) {
        const started = Date.now();
        try {
          listing = await api<Listing>(listAddress(step, refresh && step === "list", days));
        } catch (problem) {
          const error = problem instanceof Error ? problem.message : String(problem);
          if (isCurrent) setReading({ listing, step, error, took });
          return;
        }
        if (!isCurrent) return;
        kept.set(key, listing);
        took = { ...took, [step]: Date.now() - started };
        step = nextStep(listing);
        setReading({ listing, step, error: "", took });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [key, refreshed]);
  return reading;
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

/** The two steps the list is read in, each read, being read or still to come. */
function Steps({ reading }: { reading: Reading }) {
  return (
    <ol class={FL_STEPS} aria-label="Reading the list">
      {stepLines(reading.listing?.steps ?? [], reading.step, Boolean(reading.error)).map((line) => {
        const spent = reading.took[line.step];
        return (
          <li key={line.step} class={`${FL_STEP} aa-fl-step-${line.state}`} title={line.title}>
            <StepMark state={line.state} />
            <span class={line.state === "reading" ? SHINE : undefined}>{line.label}</span>
            {spent === undefined ? null : <span class="tw:text-muted tw:text-[.72rem]">{tookWords(spent)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step } = reading;
  if (step) return <Steps reading={reading} />;
  if (!listing) return null;
  const worth = listing.databases.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${count(listing.metrics_read, "CloudWatch metric")} read (about ${monthlyMoney(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.databases.length, "database")}</b>
        {` in ${listing.region}`}
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
    </p>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={DL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={DL_ROW}>
            {COLUMNS.map(({ column }) => (
              <span key={column} class={`${SKEL} ${SHEEN}`} />
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ViewsProps {
  databases: ListedDatabase[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ databases, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(databases);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-dbl-find">
        Search the databases
      </label>
      <input
        id="aa-dbl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a database: name, engine, size, status…"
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
              class={`aa-fl-view-count tw:text-[.75rem] tw:[font-variant-numeric:tabular-nums] ${each.tone === "bad" ? "tw:text-bad" : "tw:text-muted"}`}
            >
              {counts[each.key] ?? 0}
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

function Header({ sorting, onSort }: { sorting: DatabaseSorting; onSort: (column: DatabaseSortColumn) => void }) {
  return (
    <div class={DL_HEAD}>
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
            {isSorted ? `${arrow} ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

function Who({ item }: { item: ListedDatabase }) {
  const setup = setupWords(item);
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-dbl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {item.name}
        </span>
      </span>
      <span class="tw:truncate tw:mt-1 tw:text-[.78rem] tw:text-muted">{setup}</span>
    </span>
  );
}

function StatusPill({ item }: { item: ListedDatabase }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${item.tone}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {item.status}
      </span>
      {item.why ? <span class={DL_SMALL}>{item.why}</span> : null}
    </span>
  );
}

/** How much of one limit it uses: quiet while there's room, in the warning's colour when there isn't. */
function LimitCell({ item, column }: { item: ListedDatabase; column: LimitColumn }) {
  const limit = limitIn(item, column);
  if (!limit) {
    const grows = column === "storage" && item.engine.startsWith("Aurora");
    return <span class="tw:text-[.78rem] tw:text-muted">{grows ? "grows" : "—"}</span>;
  }
  const isOff = limit.tone !== "ok";
  return (
    <span title={`${limit.label}: ${limit.says}`}>
      <span
        class={`tw:[font-variant-numeric:tabular-nums]${isOff ? " tw:text-bad tw:font-semibold" : " tw:text-muted"}`}
      >
        {shareWords(limit.share)}
      </span>
      {limit.key === "capacity" ? <small class="tw:ml-1 tw:text-[.7rem] tw:text-muted">ACUs</small> : null}
      <span class={`${DL_BAR} aa-tone-${isOff ? "bad" : "ok"}`} aria-hidden="true">
        <i style={{ width: `${limit.share * FULL}%` }} />
      </span>
    </span>
  );
}

interface RowProps {
  item: ListedDatabase;
  /** Whether their numbers have been read yet. */
  hasUsage: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ item, hasUsage, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  const waiting = <span class={`${SKEL} ${SHEEN}`} />;
  return (
    <li
      {...askable("database", item.ref)}
      class={`${DL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(databasePage(item.ref))}>
        <span class={SR}>{`${item.ref}: ${item.status}`}</span>
      </a>
      <Who item={item} />
      <StatusPill item={item} />
      {LIMIT_COLUMNS.map((column) => (hasUsage ? <LimitCell key={column} item={item} column={column} /> : waiting))}
      <span
        class={FL_NUM}
        title={
          item.monthly_cost === null ? "Not known: its instance class or engine has no list price here" : undefined
        }
      >
        {monthlyMoney(item.monthly_cost)}
      </span>
    </li>
  );
}

function Notes({ listing }: { listing: Listing }) {
  return (
    <>
      {listing.notes.map((note) => (
        <p key={note.message} class={`${B_NOTE} aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </p>
      ))}
    </>
  );
}

function DatabaseTable({ listing }: { listing: Listing }) {
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<DatabaseSorting>(FIRST_SORT);
  const isArriving = useArrival(true);
  const { databases } = listing;
  const shown = useMemo(() => shownDatabases(databases, { chip, text, sorting }), [databases, chip, text, sorting]);
  useSays(listSays(databases, "databases"));
  const hasUsage = listing.steps.includes("usage");
  if (!databases.length) return <div class={FL_EMPTY}>{emptyWords(listing, "")}</div>;
  return (
    <>
      <SearchAndViews databases={databases} chip={chip} text={text} onChip={setChip} onText={setText} />
      {shown.length ? (
        <div class={FL_TABLE}>
          <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
          <ul class={FL_ROWS} aria-label="Databases">
            {shown.map((item, position) => (
              <Row key={item.ref} item={item} hasUsage={hasUsage} arrivingAt={isArriving ? position : null} />
            ))}
          </ul>
        </div>
      ) : (
        <div class={FL_EMPTY}>
          <Puzzled service="rds">{emptyWords(listing, text)}</Puzzled>
        </div>
      )}
      <p class={DL_FOOT}>
        <span>{`Read ${readAgo(listing.read_at)}. A click opens the database's page · ${listing.region}`}</span>
        <span>{`Limits: the busiest hours of ${lastDays(listing)}`}</span>
      </p>
    </>
  );
}

export function DatabaseList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useDatabases(days, refreshed);
  const { listing, error } = reading;
  const isReading = Boolean(reading.step) && !error;
  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Databases" />
          <h1>RDS &amp; Aurora</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="rds-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(RDS, DATABASE_LIST_PAGE, window)}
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
      {error ? <Trouble>{`Couldn't read ${listing ? "all of it" : "the databases"}: ${error}`}</Trouble> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <RunningOut listing={listing} />
          <DatabaseTable listing={listing} />
        </>
      ) : null}
    </ListFrame>
  );
}

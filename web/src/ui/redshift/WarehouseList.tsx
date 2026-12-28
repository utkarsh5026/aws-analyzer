/**
 * The region's Redshift warehouses (#/redshift), clusters and Serverless workgroups in one list, read in two steps so it
 * shows at once and fills in (what there is, then a week of their CloudWatch numbers). A banner leads with the worst
 * problem. A line each: its name, kind and size, its status with why, how many of the hours someone was connected, how
 * long its queries wait in line, how much it stores and its cost a month. The ECS list (ecs/EcsList.tsx) is its model.
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ListedWarehouse, WarehouseListing as Listing, WarehouseListStep } from "../../api/redshift";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, lastDays, windowKey } from "../../lib/dayWindow";
import { askable, listSays } from "../../lib/onScreen";
import {
  DAY_LIMITS,
  kindWords,
  REDSHIFT,
  shareWords,
  storedWords,
  WAREHOUSE_LIST_PAGE,
  warehousePage,
} from "../../lib/redshift";
import {
  chipCounts,
  diskTone,
  emptyWords,
  FIRST_SORT,
  isWorthALook,
  leadingWarehouse,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  shownWarehouses,
  stepLines,
  tookWords,
  totalCost,
  usedShare,
  type WarehouseSortColumn,
  type WarehouseSorting,
  waitingTone,
} from "../../lib/redshiftList";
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

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the warehouse, its status, how much it's used, waiting, what it stores and the cost. */
const RL_GRID =
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1fr)_13.5em_7.5em_7.5em_7.5em_6em]";
const RL_HEAD = `aa-rl-head ${RL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const RL_ROW = [
  `aa-rl-row ${RL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const RL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const RL_BANNER = [
  "aa-rl-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5",
  "tw:border-y tw:border-line-2",
  "tw:[&_>_svg]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
].join(" ");
const RL_BAR = [
  "aa-rl-bar tw:relative tw:block tw:h-1.5 tw:mt-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden",
  "tw:[&_i]:absolute tw:[&_i]:inset-y-0 tw:[&_i]:left-0 tw:[&_i]:rounded-[3px] tw:[&_i]:bg-line-2",
  "tw:[&.aa-tone-bad_i]:bg-bad tw:[&.aa-tone-warn_i]:bg-warn",
].join(" ");
const RL_FOOT = "aa-rl-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";
const FULL = 100;

const COLUMNS: { column: WarehouseSortColumn; label: string; title: string; align: string }[] = [
  { column: "name", label: "Warehouse", title: "Sort by name", align: LEFT },
  {
    column: "problems",
    label: "Status",
    title: "Problems first: what's down or stopped, then what's strained or unused",
    align: LEFT,
  },
  {
    column: "used",
    label: "In use",
    title: "The share of the hours in which someone was connected",
    align: LEFT,
  },
  { column: "waiting", label: "Queries wait", title: "The share of queries' time spent waiting in line", align: LEFT },
  { column: "stored", label: "Data", title: "How much it stores, and how full a cluster's disk is", align: LEFT },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost", align: RIGHT },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: WarehouseListStep | null;
  error: string;
  took: Partial<Record<WarehouseListStep, number>>;
}

/** The list, read step by step: each answer replaces the one before, and is kept for the session. */
function useWarehouses(days: DayWindow, refreshed: number): Reading {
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
      let step: WarehouseListStep | null = listing && !refresh ? nextStep(listing) : "list";
      let took: Partial<Record<WarehouseListStep, number>> = {};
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
  const worth = listing.warehouses.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${count(listing.metrics_read, "CloudWatch metric")} read (about ${monthlyMoney(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.warehouses.length, "warehouse")}</b>
        {` in ${listing.region}`}
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>{`about ${monthlyMoney(totalCost(listing.warehouses))} a month at list prices`}</span>
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to its warehouse. */
function Banner({ warehouses }: { warehouses: ListedWarehouse[] }) {
  const inWindow = useInWindow();
  const leading = leadingWarehouse(warehouses);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) return null;
  const meaning = warning.points[0];
  return (
    <div class={`${RL_BANNER} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          {`${leading.name}: `}
          <Prose parts={warning.headline} />
        </b>
        {". "}
        {meaning ? <Prose parts={meaning} /> : null}
      </p>
      <a class={GHOST} href={inWindow(warehousePage(leading.ref))}>
        {`Open ${leading.name}`}
      </a>
    </div>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={RL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={RL_ROW}>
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
  warehouses: ListedWarehouse[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ warehouses, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(warehouses);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-rl-find">
        Search the warehouses
      </label>
      <input
        id="aa-rl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a warehouse: name, endpoint, size, status…"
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

function Header({ sorting, onSort }: { sorting: WarehouseSorting; onSort: (column: WarehouseSortColumn) => void }) {
  return (
    <div class={RL_HEAD}>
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

function Who({ item }: { item: ListedWarehouse }) {
  const setup = [kindWords(item.ref), item.size, item.database].filter(Boolean).join(" · ");
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-rl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {item.name}
        </span>
      </span>
      <span class="tw:truncate tw:mt-1 tw:text-[.78rem] tw:text-muted">{setup}</span>
    </span>
  );
}

function StatusPill({ item }: { item: ListedWarehouse }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${item.tone}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {item.status}
      </span>
      {item.why ? <span class={RL_SMALL}>{item.why}</span> : null}
    </span>
  );
}

interface MeasureProps {
  /** What it says, over the bar. */
  words: string;
  /** How much of the bar is filled, 0 to 1; null draws no bar. */
  filled: number | null;
  tone?: string;
  small?: string;
}

/** A number over a bar of it, with a few words under when there's more to say. */
function Measure({ words, filled, tone = "", small = "" }: MeasureProps) {
  if (words === "—") return <span class="tw:text-muted">—</span>;
  return (
    <span>
      <span class={`tw:[font-variant-numeric:tabular-nums]${tone ? " tw:text-bad tw:font-medium" : ""}`}>{words}</span>
      {filled === null ? null : (
        <span class={`${RL_BAR} aa-tone-${tone}`} aria-hidden="true">
          <i style={{ width: `${Math.min(filled, 1) * FULL}%` }} />
        </span>
      )}
      {small ? <span class={RL_SMALL}>{small}</span> : null}
    </span>
  );
}

function Stored({ item }: { item: ListedWarehouse }) {
  const full = item.disk === null ? "" : `${Math.round(item.disk)}% full`;
  return (
    <Measure
      words={storedWords(item.stored_gb)}
      filled={item.disk === null ? null : item.disk / FULL}
      tone={diskTone(item.disk)}
      small={diskTone(item.disk) ? full : ""}
    />
  );
}

interface RowProps {
  item: ListedWarehouse;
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
      {...askable("warehouse", item.ref)}
      class={`${RL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(warehousePage(item.ref))}>
        <span class={SR}>{`${item.ref}: ${item.status}`}</span>
      </a>
      <Who item={item} />
      <StatusPill item={item} />
      {hasUsage ? <Measure words={shareWords(usedShare(item))} filled={usedShare(item)} /> : waiting}
      {hasUsage ? (
        <Measure words={shareWords(item.waiting)} filled={item.waiting} tone={waitingTone(item.waiting)} />
      ) : (
        waiting
      )}
      {hasUsage ? <Stored item={item} /> : waiting}
      <span
        class={FL_NUM}
        title={
          item.monthly_cost === null
            ? "Not known: its nodes have no list price here, or it's paused and only its storage is billed"
            : undefined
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

function WarehouseTable({ listing }: { listing: Listing }) {
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<WarehouseSorting>(FIRST_SORT);
  const isArriving = useArrival(true);
  const { warehouses } = listing;
  const shown = useMemo(() => shownWarehouses(warehouses, { chip, text, sorting }), [warehouses, chip, text, sorting]);
  useSays(listSays(warehouses, "warehouses"));
  const hasUsage = listing.steps.includes("usage");
  if (!warehouses.length) return <div class={FL_EMPTY}>{emptyWords(listing, "")}</div>;
  return (
    <>
      <SearchAndViews warehouses={warehouses} chip={chip} text={text} onChip={setChip} onText={setText} />
      {shown.length ? (
        <div class={FL_TABLE}>
          <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
          <ul class={FL_ROWS} aria-label="Warehouses">
            {shown.map((item, position) => (
              <Row key={item.ref} item={item} hasUsage={hasUsage} arrivingAt={isArriving ? position : null} />
            ))}
          </ul>
        </div>
      ) : (
        <div class={FL_EMPTY}>
          <Puzzled service="redshift">{emptyWords(listing, text)}</Puzzled>
        </div>
      )}
      <p class={RL_FOOT}>
        <span>{`Read ${readAgo(listing.read_at)}. A click opens the warehouse's page · ${listing.region}`}</span>
        <span>{`In use: hours someone was connected, of ${lastDays(listing)}`}</span>
      </p>
    </>
  );
}

export function WarehouseList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useWarehouses(days, refreshed);
  const { listing, error } = reading;
  const isReading = Boolean(reading.step) && !error;
  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Warehouses" />
          <h1>Redshift</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="redshift-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(REDSHIFT, WAREHOUSE_LIST_PAGE, window)}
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
      {error ? <Trouble>{`Couldn't read ${listing ? "all of it" : "the warehouses"}: ${error}`}</Trouble> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <Banner warehouses={listing.warehouses} />
          <WarehouseTable listing={listing} />
        </>
      ) : null}
    </ListFrame>
  );
}

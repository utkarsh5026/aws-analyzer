/**
 * The region's ECS services (#/ecs), read in two steps so the list shows at once and fills in (the services with the
 * tasks that stopped lately, then how much CPU and memory they use), each step's answer the whole list as far as it's
 * read. A banner leads with the worst problem. A line each: its name and cluster, its status with why, its tasks as
 * squares (green is up, outlined is starting, red is missing), its CPU and memory at their highest, and its cost a
 * month. Under it, the tasks run on their own, which no service keeps. The VPC list (vpc/VpcList.tsx) is its model.
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { EcsListStep, ListedService, EcsListing as Listing } from "../../api/ecs";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, windowKey } from "../../lib/dayWindow";
import { DAY_LIMITS, ECS, percentWords, SERVICE_LIST_PAGE, servicePage } from "../../lib/ecs";
import {
  chipCounts,
  type EcsSortColumn,
  type EcsSorting,
  emptyWords,
  FIRST_SORT,
  isWorthALook,
  leadingService,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  shareTone,
  shownServices,
  stepLines,
  taskSquares,
  taskWords,
  tookWords,
  totalCost,
} from "../../lib/ecsList";
import { askable, listSays } from "../../lib/onScreen";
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
import { B_NOTE, GHOST, HEAD, QUIET, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { Trouble } from "../nim/Said";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { TaskRow } from "./TaskRow";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the service, its status, its tasks, CPU, memory and the cost. */
const EL_GRID = [
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1fr)_13em_10.5em_7em_7em_5.5em]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_12em_9em_7em_5.5em]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(5)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(4)]:hidden",
].join(" ");
const EL_HEAD = `aa-el-head ${EL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const EL_ROW = [
  `aa-el-row ${EL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const EL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const EL_BANNER = [
  "aa-el-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5",
  "tw:border-y tw:border-line-2",
  "tw:[&_>_svg]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
].join(" ");
const EL_SQUARE = [
  "aa-el-square tw:block tw:w-3 tw:h-3 tw:rounded-[3px] tw:[border:1.5px_solid_var(--ok)] tw:[&.aa-up]:bg-ok",
  "tw:[&.aa-starting]:border-dashed tw:[&.aa-missing]:border-bad tw:[&.aa-missing]:bg-bad-soft",
].join(" ");
const EL_BAR = [
  "aa-el-bar tw:relative tw:block tw:h-1.5 tw:mt-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden",
  "tw:[&_i]:absolute tw:[&_i]:inset-y-0 tw:[&_i]:left-0 tw:[&_i]:rounded-[3px] tw:[&_i]:bg-line-2",
  "tw:[&.aa-tone-bad_i]:bg-bad tw:[&.aa-tone-warn_i]:bg-warn",
].join(" ");
const EL_FOOT = "aa-el-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";
const FULL = 100;

const COLUMNS: { column: EcsSortColumn; label: string; title: string; align: string }[] = [
  { column: "name", label: "Service", title: "Sort by name", align: LEFT },
  {
    column: "problems",
    label: "Status",
    title: "Problems first: what's down, then what's short of tasks",
    align: LEFT,
  },
  { column: "tasks", label: "Tasks", title: "Sort by how many tasks it should run", align: LEFT },
  { column: "cpu", label: "CPU, highest", title: "The highest any task reached in these days", align: LEFT },
  { column: "memory", label: "Memory, highest", title: "The highest any task reached in these days", align: LEFT },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost", align: RIGHT },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: EcsListStep | null;
  error: string;
  took: Partial<Record<EcsListStep, number>>;
}

/** The list, read step by step: each answer replaces the one before, and is kept for the session. */
function useServices(days: DayWindow, refreshed: number): Reading {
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
      let step: EcsListStep | null = listing && !refresh ? nextStep(listing) : "list";
      let took: Partial<Record<EcsListStep, number>> = {};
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
  const worth = listing.services.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${count(listing.metrics_read, "CloudWatch metric")} read (about ${monthlyMoney(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.services.length, "service")}</b>
        {` in ${count(listing.clusters.length, "cluster")}`}
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>{`about ${monthlyMoney(totalCost(listing.services))} a month on Fargate`}</span>
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to its service. */
function Banner({ services }: { services: ListedService[] }) {
  const inWindow = useInWindow();
  const leading = leadingService(services);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) return null;
  const meaning = warning.points[0];
  return (
    <div class={`${EL_BANNER} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          {`${leading.ref}: `}
          <Prose parts={warning.headline} />
        </b>
        {". "}
        {meaning ? <Prose parts={meaning} /> : null}
      </p>
      <a class={GHOST} href={inWindow(servicePage(leading.ref))}>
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
      <div class={EL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={EL_ROW}>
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
  services: ListedService[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ services, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(services);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-el-find">
        Search the services
      </label>
      <input
        id="aa-el-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a service: name, cluster, version, status…"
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

function Header({ sorting, onSort }: { sorting: EcsSorting; onSort: (column: EcsSortColumn) => void }) {
  return (
    <div class={EL_HEAD}>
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

function Who({ item }: { item: ListedService }) {
  const setup = [item.cluster, item.launch, item.size].filter(Boolean).join(" · ");
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-el-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {item.name}
        </span>
      </span>
      <span class="tw:truncate tw:mt-1 tw:text-[.78rem] tw:text-muted">{setup}</span>
    </span>
  );
}

function StatusPill({ item }: { item: ListedService }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${item.tone}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {item.status}
      </span>
      {item.why ? <span class={EL_SMALL}>{item.why}</span> : null}
    </span>
  );
}

/** Its tasks as squares, those missing in red, and how many run in words. */
function Tasks({ item }: { item: ListedService }) {
  const { squares, more } = taskSquares(item);
  return (
    <span>
      <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-[3px]" aria-hidden="true">
        {squares.map((state, place) => (
          <span key={place} class={`${EL_SQUARE} aa-${state}`} />
        ))}
        {more ? <span class="tw:text-[.76rem] tw:text-muted">{`+${more}`}</span> : null}
      </span>
      <span class={EL_SMALL}>{taskWords(item)}</span>
    </span>
  );
}

/** The highest share of a task's CPU or memory used, as a number over a bar. */
function Share({ percent, isMemory = false }: { percent: number | null; isMemory?: boolean }) {
  if (percent === null) return <span class="tw:text-muted">—</span>;
  return (
    <span>
      <span class="tw:[font-variant-numeric:tabular-nums]">{percentWords(percent)}</span>
      <span class={`${EL_BAR} aa-tone-${shareTone(percent, isMemory)}`} aria-hidden="true">
        <i style={{ width: `${Math.min(percent, FULL)}%` }} />
      </span>
    </span>
  );
}

interface RowProps {
  item: ListedService;
  /** Whether the CPU and memory have been read yet. */
  hasUsage: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ item, hasUsage, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  const waiting = <span class={`${SKEL} ${SHEEN}`} />;
  return (
    <li
      {...askable("service", item.ref)}
      class={`${EL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(servicePage(item.ref))}>
        <span class={SR}>{`${item.ref}: ${item.status}`}</span>
      </a>
      <Who item={item} />
      <StatusPill item={item} />
      <Tasks item={item} />
      {hasUsage ? <Share percent={item.cpu_peak} /> : waiting}
      {hasUsage ? <Share percent={item.memory_peak} isMemory /> : waiting}
      <span class={FL_NUM} title={item.monthly_cost === null ? "Its tasks run on your own instances" : undefined}>
        {monthlyMoney(item.monthly_cost)}
      </span>
    </li>
  );
}

/** What the squares mean, under the table. */
function Legend() {
  const marks = [
    ["up", "running"],
    ["starting", "starting"],
    ["missing", "missing"],
  ];
  return (
    <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3.5 tw:gap-y-1">
      {marks.map(([state, words]) => (
        <span key={state} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <span class={`${EL_SQUARE} aa-${state}`} aria-hidden="true" />
          {words}
        </span>
      ))}
    </span>
  );
}

/** The tasks no service keeps (a scheduled job, a migration), those that failed first. */
function LoneTasks({ listing }: { listing: Listing }) {
  if (!listing.lone_tasks.length) return null;
  return (
    <section class="aa-el-lone tw:flex tw:flex-col tw:gap-2 tw:mt-3" aria-label="Tasks run on their own">
      <h2 class="tw:m-0 tw:text-[1.05rem] tw:font-semibold">Tasks run on their own</h2>
      <p class={QUIET}>
        Scheduled jobs and one-off tasks that no service keeps. ECS forgets a stopped task after about an hour.
      </p>
      <ul class={`${FL_TABLE} tw:m-0 tw:p-0 tw:list-none`}>
        {listing.lone_tasks.map((task) => (
          <TaskRow key={task.id} task={task} label={`${task.cluster}/${task.definition}`} />
        ))}
      </ul>
    </section>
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

function ServiceTable({ listing }: { listing: Listing }) {
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<EcsSorting>(FIRST_SORT);
  const isArriving = useArrival(true);
  const { services } = listing;
  const shown = useMemo(() => shownServices(services, { chip, text, sorting }), [services, chip, text, sorting]);
  useSays(listSays(services, "services"));
  const hasUsage = listing.steps.includes("usage");
  if (!services.length) return <div class={FL_EMPTY}>{emptyWords(listing, "")}</div>;
  return (
    <>
      <SearchAndViews services={services} chip={chip} text={text} onChip={setChip} onText={setText} />
      {shown.length ? (
        <div class={FL_TABLE}>
          <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
          <ul class={FL_ROWS} aria-label="Services">
            {shown.map((item, position) => (
              <Row key={item.ref} item={item} hasUsage={hasUsage} arrivingAt={isArriving ? position : null} />
            ))}
          </ul>
        </div>
      ) : (
        <div class={FL_EMPTY}>
          <Puzzled service="ecs">{emptyWords(listing, text)}</Puzzled>
        </div>
      )}
      <p class={EL_FOOT}>
        <span>{`Read ${readAgo(listing.read_at)}. A click opens the service's page · ${listing.region}`}</span>
        <Legend />
      </p>
    </>
  );
}

export function EcsList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useServices(days, refreshed);
  const { listing, error } = reading;
  const isReading = Boolean(reading.step) && !error;
  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Services" />
          <h1>ECS services</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="ecs-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(ECS, SERVICE_LIST_PAGE, window)}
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
      {error ? <Trouble>{`Couldn't read ${listing ? "all of it" : "the services"}: ${error}`}</Trouble> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <Banner services={listing.services} />
          <ServiceTable listing={listing} />
          <LoneTasks listing={listing} />
        </>
      ) : null}
    </ListFrame>
  );
}

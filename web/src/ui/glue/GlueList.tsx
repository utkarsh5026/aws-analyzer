/**
 * The region's Glue jobs (#/glue), read in two steps so the list shows at once and fills in (the jobs with what starts
 * them, then each one's runs over the last 7 days), each step's answer the whole list as far as it's read. A banner
 * leads with the worst problem. A line each: its name and size, its status with why, its newest runs as bars (as tall as
 * they took long, red when they failed), what starts it, how long it usually takes and what it costs a month. The ECS
 * service list (ecs/EcsList.tsx) is its model.
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { JobListStep, ListedJob, JobListing as Listing } from "../../api/glue";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, inDays, windowKey } from "../../lib/dayWindow";
import { monthlyMoney, tookWords } from "../../lib/functionList";
import { DAY_LIMITS, GLUE, JOB_LIST_PAGE, jobPage, tookTime } from "../../lib/glue";
import {
  chipCounts,
  emptyWords,
  FIRST_SORT,
  isWorthALook,
  type JobSortColumn,
  type JobSorting,
  leadingJob,
  listAddress,
  listTotals,
  nextSorting,
  nextStep,
  offeredChips,
  recentBars,
  runsWords,
  shownJobs,
  stepLines,
} from "../../lib/glueList";
import { askable, listSays } from "../../lib/onScreen";
import { routeFor } from "../../lib/route";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { ListFrame, useInWindow, useListDays } from "../ListFrame";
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
import { TONE_FILL } from "./parts";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the job, its status, its newest runs, what starts it, how long it takes and the cost. */
const GL_GRID = [
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1fr)_14em_10.5em_11em_6.5em_5.5em]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_14em_10.5em_5em_5.5em]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(5)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(4)]:hidden",
].join(" ");
const GL_HEAD = `aa-gl-head ${GL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const GL_ROW = [
  `aa-gl-row ${GL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const GL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const GL_BANNER = [
  "aa-gl-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5",
  "tw:border-y tw:border-line-2",
  "tw:[&_>_svg]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
].join(" ");
const GL_BARS = "aa-gl-bars tw:flex tw:items-end tw:gap-[2px] tw:h-6.5";
const GL_FOOT = "aa-gl-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";
const FULL = 100;

const COLUMNS: { column: JobSortColumn | "starts"; label: string; title: string; align: string }[] = [
  { column: "name", label: "Job", title: "Sort by name", align: LEFT },
  { column: "problems", label: "Status", title: "Problems first: what can't run, then what's failing", align: LEFT },
  { column: "runs", label: "Newest runs", title: "Sort by how often it ran in these days", align: LEFT },
  { column: "starts", label: "Starts", title: "", align: LEFT },
  { column: "typical", label: "Takes", title: "Sort by how long a run that works usually takes", align: RIGHT },
  { column: "cost", label: "$ / month", title: "Sort by what a month costs at the pace of these days", align: RIGHT },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: JobListStep | null;
  error: string;
  took: Partial<Record<JobListStep, number>>;
}

/** The list, read step by step: each answer replaces the one before, and is kept for the session. */
function useJobs(days: DayWindow, refreshed: number): Reading {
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
      let step: JobListStep | null = listing && !refresh ? nextStep(listing) : "list";
      let took: Partial<Record<JobListStep, number>> = {};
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
  const worth = listing.jobs.filter(isWorthALook).length;
  const totals = listTotals(listing.jobs);
  const failed = totals.failed ? `, ${monthlyMoney(totals.failedCost)} of it on runs that failed` : "";
  return (
    <p class={FL_LINE}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.jobs.length, "job")}</b>
        {`, ${count(totals.runs, "run")} ${inDays(listing)}`}
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>{`about ${monthlyMoney(totals.cost)}${failed}`}</span>
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to its job. */
function Banner({ jobs }: { jobs: ListedJob[] }) {
  const inWindow = useInWindow();
  const leading = leadingJob(jobs);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) return null;
  const meaning = warning.points[0];
  return (
    <div class={`${GL_BANNER} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          {`${leading.name}: `}
          <Prose parts={warning.headline} />
        </b>
        {". "}
        {meaning ? <Prose parts={meaning} /> : null}
      </p>
      <a class={GHOST} href={inWindow(jobPage(leading.name))}>
        Open the job
      </a>
    </div>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={GL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={GL_ROW}>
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
  jobs: ListedJob[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ jobs, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(jobs);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-gl-find">
        Search the jobs
      </label>
      <input
        id="aa-gl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a job: name, version, workers, schedule, status…"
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

function Header({ sorting, onSort }: { sorting: JobSorting; onSort: (column: JobSortColumn) => void }) {
  return (
    <div class={GL_HEAD}>
      {COLUMNS.map(({ column, label, title, align }) => {
        if (column === "starts")
          return (
            <span key={column} class="tw:text-[.78rem] tw:text-muted">
              {label}
            </span>
          );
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

function Who({ item }: { item: ListedJob }) {
  const setup = [item.version, item.size, item.kind === "Spark" ? "" : item.kind].filter(Boolean).join(" · ");
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-gl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {item.name}
        </span>
      </span>
      <span class="tw:truncate tw:mt-1 tw:text-[.78rem] tw:text-muted">{setup}</span>
    </span>
  );
}

function StatusPill({ item }: { item: ListedJob }) {
  return (
    <span class="tw:min-w-0">
      <span class={`${FL_STATUS} aa-tone-${item.tone}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {item.status}
      </span>
      {item.why ? <span class={GL_SMALL}>{item.why}</span> : null}
    </span>
  );
}

/** Its newest runs as bars, oldest first, and how many failed in words. */
function Runs({ item }: { item: ListedJob }) {
  const days = useListDays();
  return (
    <span>
      {item.recent.length ? (
        <span class={GL_BARS} aria-hidden="true">
          {recentBars(item.recent).map((bar) => (
            <i
              key={bar.id}
              class={`tw:w-[5px] tw:rounded-[2px] ${TONE_FILL[bar.tone] ?? TONE_FILL.idle}`}
              style={{ height: `${bar.height * FULL}%` }}
            />
          ))}
        </span>
      ) : null}
      <span class={GL_SMALL}>{runsWords(item, days)}</span>
    </span>
  );
}

interface RowProps {
  item: ListedJob;
  /** Whether the runs have been read yet. */
  hasRuns: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ item, hasRuns, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  const waiting = <span class={`${SKEL} ${SHEEN}`} />;
  return (
    <li
      {...askable("job", item.name)}
      class={`${GL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(jobPage(item.name))}>
        <span class={SR}>{`${item.name}: ${item.status}`}</span>
      </a>
      <Who item={item} />
      <StatusPill item={item} />
      {hasRuns ? <Runs item={item} /> : waiting}
      <span class="tw:text-[.82rem] tw:text-muted">{item.starts || "nothing in Glue"}</span>
      {hasRuns ? <span class={FL_NUM}>{tookTime(item.typical_seconds)}</span> : waiting}
      {hasRuns ? <span class={FL_NUM}>{monthlyMoney(item.monthly)}</span> : waiting}
    </li>
  );
}

/** What the bars mean, under the table. */
function Legend() {
  const marks = [
    ["ok", "worked"],
    ["bad", "failed"],
    ["going", "running"],
    ["idle", "stopped"],
  ];
  return (
    <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3.5 tw:gap-y-1">
      {marks.map(([tone = "", words]) => (
        <span key={tone} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <i class={`tw:w-[5px] tw:h-3 tw:rounded-[2px] ${TONE_FILL[tone]}`} aria-hidden="true" />
          {words}
        </span>
      ))}
      <span>taller took longer</span>
    </span>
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

function JobTable({ listing }: { listing: Listing }) {
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<JobSorting>(FIRST_SORT);
  const isArriving = useArrival(true);
  const { jobs } = listing;
  const shown = useMemo(() => shownJobs(jobs, { chip, text, sorting }), [jobs, chip, text, sorting]);
  useSays(listSays(jobs, "jobs"));
  const hasRuns = listing.steps.includes("runs");
  if (!jobs.length) return <div class={FL_EMPTY}>{emptyWords(listing, "")}</div>;
  return (
    <>
      <SearchAndViews jobs={jobs} chip={chip} text={text} onChip={setChip} onText={setText} />
      {shown.length ? (
        <div class={FL_TABLE}>
          <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
          <ul class={FL_ROWS} aria-label="Jobs">
            {shown.map((item, position) => (
              <Row key={item.name} item={item} hasRuns={hasRuns} arrivingAt={isArriving ? position : null} />
            ))}
          </ul>
        </div>
      ) : (
        <div class={FL_EMPTY}>
          <Puzzled service="glue">{emptyWords(listing, text)}</Puzzled>
        </div>
      )}
      <p class={GL_FOOT}>
        <span>{`Read ${readAgo(listing.read_at)}. A click opens the job's page · ${listing.region}`}</span>
        <Legend />
      </p>
    </>
  );
}

export function GlueList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useJobs(days, refreshed);
  const { listing, error } = reading;
  const isReading = Boolean(reading.step) && !error;
  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Jobs" />
          <h1>Glue jobs</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="glue-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(GLUE, JOB_LIST_PAGE, window)}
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
      {error ? <Trouble>{`Couldn't read ${listing ? "all of it" : "the jobs"}: ${error}`}</Trouble> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <Banner jobs={listing.jobs} />
          <JobTable listing={listing} />
        </>
      ) : null}
    </ListFrame>
  );
}

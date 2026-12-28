/**
 * API Gateway's API list (#/apigateway/apis, in place of the apis() report): every REST, HTTP and WebSocket API in the
 * server's region, read in two steps so the list shows at once and fills in (the APIs with their routes and stages,
 * then CloudWatch's numbers), each step's answer the whole list as far as it's read. A banner leads with the worst
 * problem in a sentence and the button to where it's fixed. A line each: its name, kind, stages and who may call it,
 * its status with why, its calls a day with the failed part red, its server errors, how close its slowest calls come
 * to API Gateway's time limit, and its cost a month with what it's made of. The views (all, and failing, open to
 * anyone, near time limit, no access log and not used when any is), the search and a click on a column header filter
 * and sort in the page, without asking again; a click on a line opens the API's page. Step Functions' state machine
 * list (stepfunctions/MachineList.tsx) is its model, and they share their look (listLook.ts).
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { ApiListStep, ListedApi, ApiList as Listing } from "../../api/apiList";
import { api } from "../../api/client";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import {
  type ApiSortColumn,
  type ApiSorting,
  bannerTarget,
  chipCounts,
  dayBars,
  emptyWords,
  errorTone,
  FIRST_SORT,
  kindsWords,
  leadingApi,
  limitMeter,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  noMeterWords,
  offeredChips,
  parseRemembered,
  READING_WORDS,
  REMEMBER_MOST_CHARS,
  REMEMBERED_KEY,
  shareWords,
  shortCount,
  shownApis,
  stepLines,
  tookWords,
  worthALook,
} from "../../lib/apiList";
import { API_LIST_PAGE, APIGATEWAY, apiPage, DAY_LIMITS } from "../../lib/apiPage";
import { askedDays, type DayWindow, inDays, isUsual, windowKey } from "../../lib/dayWindow";
import { askable, listSays } from "../../lib/onScreen";
import { routeFor } from "../../lib/route";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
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
  SKEL,
} from "../listLook";
import { B_NOTE, GHOST, HEAD, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { SmallTrouble } from "../nim/Said";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { WatchLineButton } from "../watch/WatchButton";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the API, its status, calls a day, server errors, the slowest calls and the cost. */
const AL_GRID = [
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:grid-cols-[minmax(0,1fr)_11em_10.5em_4.2em_10.5em_7.5em]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_11em_4.2em_10.5em_7.5em]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(4)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(3)]:hidden",
].join(" ");
const AL_HEAD = `aa-al-head ${AL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const AL_ROW = [
  `aa-al-row ${AL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:text-[.9rem] tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const AL_META = "aa-al-meta tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mt-1 tw:text-[.78rem] tw:text-muted";
const AL_KIND = [
  "aa-al-kind tw:text-[.68rem] tw:font-semibold tw:py-px tw:px-1.5 tw:rounded-sm",
  "tw:border tw:border-line-2 tw:text-ink",
].join(" ");
const KIND_TONE: Record<string, string> = {
  REST: "tw:[border-color:color-mix(in_srgb,var(--accent)_45%,transparent)] tw:text-accent-deep",
  HTTP: "tw:[border-color:color-mix(in_srgb,var(--ok)_45%,transparent)] tw:text-ok",
  WEBSOCKET: "tw:[border-color:color-mix(in_srgb,var(--warn)_45%,transparent)] tw:text-warn",
};
const AL_STAGE = "aa-al-stage tw:font-mono tw:text-[.72rem] tw:px-1.5 tw:rounded tw:bg-paper-2 tw:text-ink";
const AL_WHY = "aa-al-why tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const AL_BANNER = [
  "aa-al-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5",
  "tw:border-y tw:border-line-2",
  "tw:[&_>_svg]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
].join(" ");
const AL_SPARK = "aa-al-spark tw:block tw:w-[92px] tw:h-7 tw:flex-none";
const AL_METER = "aa-al-meter tw:block tw:relative tw:h-1.5 tw:mt-1.5 tw:rounded-[3px] tw:bg-paper-2";
const AL_METER_FILL = [
  "aa-al-meter-fill tw:block tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-[3px] tw:bg-muted",
  "tw:[.aa-tone-warn_&]:bg-warn tw:[.aa-tone-bad_&]:bg-bad tw:[transform-origin:left]",
  "tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_.3s_both]",
].join(" ");
const AL_LIMIT_MARK =
  "aa-al-limit tw:absolute tw:-right-px tw:-inset-y-[3px] tw:w-0.5 tw:rounded-[1px] tw:bg-ink tw:opacity-35";
const AL_FOOT = "aa-al-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";

const COLUMNS: { column: ApiSortColumn; label: string; title: string }[] = [
  { column: "name", label: "API", title: "Sort by name" },
  { column: "problems", label: "Status", title: "Problems first: failing and open to anyone, then the most warnings" },
  { column: "calls", label: "Calls", title: "Sort by calls (WebSocket: messages)" },
  { column: "errors", label: "5xx", title: "Sort by the share of calls that got a server error" },
  {
    column: "slowest",
    label: "Slowest calls · limit",
    title: "Sort by how close the slowest 5% of calls come to API Gateway's time limit",
  },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost" },
];

/** Where a column's header and cells sit: name and status to the left, the numbers to the right. */
const ALIGN: Record<ApiSortColumn, string> = {
  name: "tw:[&]:text-left",
  problems: "tw:[&]:text-left",
  calls: "tw:[&]:text-left",
  errors: "tw:text-right",
  slowest: "tw:[&]:text-left",
  cost: "tw:text-right",
};

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: ApiListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<ApiListStep, number>>;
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
function useApiList(days: DayWindow, refreshed: number): Reading {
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
      let step: ApiListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<ApiListStep, number>> = {};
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
          <li key={line.step} class={`${FL_STEP} aa-fl-step-${line.state}`} title={READING_WORDS[line.step]}>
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

/** The region's calls and bill, once the numbers are in: '4.8M calls in 7 days', 'about $58 a month'. */
function totals(listing: Listing): string[] {
  const read = listing.apis.filter((each) => each.requests !== null);
  if (!read.length) return [];
  const calls = read.reduce((sum, each) => sum + (each.requests ?? 0), 0);
  const bill = listing.apis.reduce((sum, each) => sum + (each.monthly_cost ?? 0), 0);
  return [
    `${shortCount(calls)} calls ${inDays(listing)}`,
    `about $${Math.round(bill).toLocaleString("en-US")} a month`,
  ];
}

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step, error, isRemembered } = reading;
  if (error) {
    return (
      <SmallTrouble class={FL_LINE}>
        {`Couldn't read ${step === "list" || !listing ? "the APIs" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? count(listing.apis.length, "API") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = worthALook(listing.apis);
  const cost = listing.metrics_read
    ? `${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (about ${monthlyMoney(listing.read_cost)})`
    : "";
  const kinds = kindsWords(listing.apis);
  return (
    <p class={FL_LINE} title={cost}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.apis.length, "API")}</b>
        {kinds ? `: ${kinds}` : ""}
      </span>
      {worth ? <span class="aa-al-worth tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : null}
      {!worth && listing.apis.length ? <span>all healthy</span> : null}
      {totals(listing).map((words) => (
        <span key={words}>{words}</span>
      ))}
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to where it's fixed. */
function Banner({ apis }: { apis: ListedApi[] }) {
  const inWindow = useInWindow();
  const leading = leadingApi(apis);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) return null;
  return (
    <div class={`${AL_BANNER} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          <Prose parts={warning.headline} />
        </b>{" "}
        {warning.points.map((point, place) => (
          <span key={place}>
            <Prose parts={point} />{" "}
          </span>
        ))}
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
  const labelOf = useColumnLabel("calls");
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={AL_HEAD}>
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`${FL_COL} ${ALIGN[column]}`}>
            {labelOf(column, label)}
          </span>
        ))}
      </div>
      <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={AL_ROW}>
            <span class={FL_WHO}>
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${25 + ((row * 23) % 20)}%` }} />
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
  apis: ListedApi[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ apis, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(apis);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-al-find">
        Search the APIs
      </label>
      <input
        id="aa-al-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find an API: name, ID, stage, authorizer, function…"
        onInput={(event) => onText(event.currentTarget.value)}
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

interface HeaderProps {
  sorting: ApiSorting;
  onSort: (column: ApiSortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  const labelOf = useColumnLabel("calls");
  return (
    <div class={AL_HEAD}>
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? "↓" : "↑") : "";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} ${ALIGN[column]}${isSorted ? " aa-on" : ""}`}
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

/** Its kind, stages and who may call it, under its name. */
function Meta({ item }: { item: ListedApi }) {
  const isOpen = item.open_routes > 0;
  return (
    <span class={AL_META}>
      <span class={`${AL_KIND} ${KIND_TONE[item.kind] ?? ""}`}>{item.kind_label}</span>
      {item.stages.map((stage) => (
        <span key={stage} class={AL_STAGE}>
          {stage}
        </span>
      ))}
      {item.auth ? (
        <span class={isOpen ? "aa-al-open tw:text-bad tw:font-semibold tw:inline-flex tw:items-center tw:gap-1" : ""}>
          {isOpen ? <Icon of={TriangleAlert} /> : null}
          {item.auth}
        </span>
      ) : null}
    </span>
  );
}

function StatusPill({ item }: { item: ListedApi }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${item.tone || "unread"}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {item.status}
      </span>
      {item.why ? <span class={AL_WHY}>{item.why}</span> : null}
    </span>
  );
}

const SPARK_WIDTH = 92;
const SPARK_HEIGHT = 28;
const SPARK_GAP = 3;

/** Calls a day as bars, the busiest day full height, each day's server errors in red at its foot. */
function Spark({ trend }: { trend: [number, number][] }) {
  const bars = dayBars(trend);
  if (!bars.length) return null;
  const width = (SPARK_WIDTH - SPARK_GAP * (bars.length - 1)) / bars.length;
  return (
    <svg class={AL_SPARK} viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} aria-hidden="true">
      {bars.map((bar, day) => {
        const left = day * (width + SPARK_GAP);
        const calls = Math.max(bar.calls * SPARK_HEIGHT, 1.5);
        const failed = bar.failed * SPARK_HEIGHT;
        return (
          <g key={day}>
            <rect
              class={bar.calls ? "tw:fill-line-2" : "tw:fill-line"}
              x={left}
              y={SPARK_HEIGHT - calls}
              width={width}
              height={calls}
              rx={1.5}
            />
            {failed ? (
              <rect class="tw:fill-bad" x={left} y={SPARK_HEIGHT - failed} width={width} height={failed} rx={1.5} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function Calls({ item }: { item: ListedApi }) {
  return (
    <span class="aa-al-calls tw:flex tw:items-center tw:justify-between tw:gap-2.5">
      <Spark trend={item.trend} />
      <span class={`${FL_NUM} tw:leading-tight`}>
        {shortCount(item.requests)}
        {item.kind === "WEBSOCKET" ? <span class="tw:block tw:text-[.72rem] tw:text-muted">messages</span> : null}
      </span>
    </span>
  );
}

/** How close its slowest 5% of calls come to the most API Gateway waits, as a meter ending at the limit. */
function Limit({ item }: { item: ListedApi }) {
  const meter = limitMeter(item);
  if (!meter) return <span class="aa-al-nolimit tw:text-muted tw:text-[.85rem]">{noMeterWords(item)}</span>;
  return (
    <span class={`aa-al-slowest tw:block aa-tone-${meter.tone || "none"}`}>
      <span class="tw:flex tw:justify-between tw:items-baseline tw:gap-2 tw:[font-variant-numeric:tabular-nums]">
        <span class="tw:font-medium">{meter.took}</span>
        <span class="tw:text-[.74rem] tw:text-muted">{meter.words}</span>
      </span>
      <span class={AL_METER}>
        <span class={AL_METER_FILL} style={{ width: `${Math.max(meter.share * 100, 1.5)}%` }} />
        <span class={AL_LIMIT_MARK} />
      </span>
    </span>
  );
}

function Cost({ item }: { item: ListedApi }) {
  return (
    <span class={`${FL_NUM} tw:leading-tight`}>
      {monthlyMoney(item.monthly_cost)}
      {item.cost_note ? <span class="tw:block tw:text-[.72rem] tw:text-muted">{item.cost_note}</span> : null}
    </span>
  );
}

interface RowProps {
  item: ListedApi;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ item, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  const isRead = item.requests !== null;
  const tone = errorTone(item);
  return (
    <li
      {...askable("API", item.name, { key: "api" })}
      class={`${AL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(apiPage(item.name))}>
        <span class={SR}>{`${item.name}: ${item.status}`}</span>
      </a>
      <span class={FL_WHO}>
        <span class={FL_NAME}>
          <span class="aa-al-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
            {item.name}
          </span>
          <WatchLineButton href={apiPage(item.name)} />
        </span>
        {item.read_error ? <span class={`${FL_RT} aa-tone-bad`}>{item.read_error}</span> : <Meta item={item} />}
      </span>
      <StatusPill item={item} />
      {isRead ? (
        <>
          <Calls item={item} />
          <span class={`${FL_NUM}${tone ? ` aa-tone-${tone}` : ""}`}>{shareWords(item.rate_5xx)}</span>
          <Limit item={item} />
          <Cost item={item} />
        </>
      ) : (
        COLUMNS.slice(2).map(({ column }) => <span key={column} class={`${SKEL} ${SHEEN}`} />)
      )}
    </li>
  );
}

export function ApiList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useApiList(days, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<ApiSorting>(FIRST_SORT);
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const apis = listing?.apis ?? [];
  const shown = useMemo(() => shownApis(apis, { chip, text, sorting }), [apis, chip, text, sorting]);
  useSays(listSays(apis, "APIs"));
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;

  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="APIs" />
          <h1>APIs</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="api-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(APIGATEWAY, API_LIST_PAGE, window)}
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
          <Banner apis={apis} />
          {apis.length ? (
            <SearchAndViews apis={apis} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={isStale ? "aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none" aria-label="APIs">
                  {shown.map((item, position) => (
                    <Row key={item.id} item={item} arrivingAt={isArriving ? position : null} />
                  ))}
                </ul>
              </div>
            ) : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="apigateway">{emptyWords(listing, text, chip)}</Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
              </div>
            )}
          </div>
          {apis.length ? (
            <p class={AL_FOOT}>
              <span>{`Read ${readAgo(listing.read_at)}. A click opens the API's page: routes, errors, performance, calls.`}</span>
              <span>{`CloudWatch's daily numbers, in UTC days · ${listing.region}`}</span>
            </p>
          ) : null}
        </>
      ) : null}
    </ListFrame>
  );
}

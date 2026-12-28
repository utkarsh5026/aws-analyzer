/**
 * The region's VPC list (#/vpc/vpcs, in place of the vpcs() report), read in two steps so it shows at once and fills in
 * (the VPCs with everything in them, then what their NAT gateways carried), each step's answer the whole list as far
 * as it's read. A banner leads with the worst problem and the button to its VPC. A line each: its name and range, its
 * status with why, what runs inside, its subnets as squares by zone (green gets out, red can't, grey is public or has
 * no route out; solid where something runs), its NAT traffic a day and its cost a month. The views, the search and a
 * click on a column header filter and sort in the page, without asking again; a click on a line opens the VPC's page.
 * API Gateway's API list (apigateway/ApiList.tsx) is its model, and they share their look (listLook.ts).
 */

import { Check, CircleAlert, RotateCw, TriangleAlert } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { Service } from "../../api/types";
import type { ListedVpc, VpcListing as Listing, VpcListStep } from "../../api/vpcList";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { askedDays, type DayWindow, isUsual, windowKey } from "../../lib/dayWindow";
import { askable, listSays } from "../../lib/onScreen";
import { routeFor } from "../../lib/route";
import {
  bannerTarget,
  chipCounts,
  dayHeights,
  emptyWords,
  FIRST_SORT,
  gbWords,
  isWorthALook,
  leadingVpc,
  listAddress,
  monthlyMoney,
  nextSorting,
  nextStep,
  noNatWords,
  offeredChips,
  parseRemembered,
  REMEMBER_MOST_CHARS,
  REMEMBERED_KEY,
  shownVpcs,
  stepLines,
  subnetSquares,
  subnetWords,
  tookWords,
  type VpcSortColumn,
  type VpcSorting,
} from "../../lib/vpcList";
import { DAY_LIMITS, VPC, VPC_LIST_PAGE, vpcPage } from "../../lib/vpcPage";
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
import { ThingIcon } from "./ThingIcon";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The list's six columns: the VPC, its status, what runs inside, its subnets, NAT traffic and the cost. */
const VL_GRID = [
  "tw:grid tw:items-center tw:gap-4 tw:px-5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1fr)_12em_8em_10.5em_10em_5.5em]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_12em_8em_10em_5.5em]",
  "tw:@max-[940px]:[&:has(.aa-fl-open)>:nth-child(5)]:hidden",
  "tw:@max-[940px]:[&:not(:has(.aa-fl-open))>:nth-child(4)]:hidden",
].join(" ");
const VL_HEAD = `aa-vl-head ${VL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const VL_ROW = [
  `aa-vl-row ${VL_GRID} tw:relative tw:min-h-17 tw:py-2 tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-fl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const VL_META =
  "aa-vl-meta tw:flex tw:items-center tw:whitespace-nowrap tw:gap-1.5 tw:mt-1 tw:text-[.78rem] tw:text-muted";
const VL_TAG = "aa-vl-default tw:text-[.72rem] tw:px-1.5 tw:rounded tw:bg-paper-2 tw:text-ink";
const VL_SMALL = "tw:block tw:mt-1 tw:text-[.76rem] tw:text-muted";
const VL_BANNER = [
  "aa-vl-banner tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-4 tw:py-3.5",
  "tw:border-y tw:border-line-2",
  "tw:[&_>_svg]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-[.92rem] tw:[&_p]:leading-[1.55]",
].join(" ");
const VL_THING = [
  "aa-vl-thing tw:inline-flex tw:items-center tw:gap-1 tw:[font-variant-numeric:tabular-nums]",
  "tw:[&_img]:w-4 tw:[&_img]:h-4 tw:[&_img]:rounded-[3px] tw:[&_svg]:text-muted",
].join(" ");
const VL_SQUARE = [
  "aa-vl-square tw:block tw:w-3 tw:h-3 tw:rounded-[3px] tw:[border:1.5px_solid_var(--line-2)]",
  "tw:[&.aa-tone-ok]:border-ok tw:[&.aa-tone-bad]:border-bad tw:[&.aa-lived]:bg-line-2",
  "tw:[&.aa-lived.aa-tone-ok]:bg-ok tw:[&.aa-lived.aa-tone-bad]:bg-bad",
].join(" ");
const VL_FOOT = "aa-vl-foot tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";
const RIGHT = "tw:text-right";

const COLUMNS: { column: VpcSortColumn; label: string; title: string; align: string }[] = [
  { column: "name", label: "VPC", title: "Sort by name", align: LEFT },
  {
    column: "problems",
    label: "Status",
    title: "Problems first: what can't get out, then the most warnings",
    align: LEFT,
  },
  { column: "inside", label: "Runs inside", title: "Sort by how many things run in it", align: LEFT },
  { column: "subnets", label: "Subnets by zone", title: "Sort by how many subnets it has", align: LEFT },
  { column: "traffic", label: "NAT", title: "Sort by what its NAT gateways carried", align: LEFT },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost", align: RIGHT },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: VpcListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<VpcListStep, number>>;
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
function useVpcList(days: DayWindow, refreshed: number): Reading {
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
      let step: VpcListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<VpcListStep, number>> = {};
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
        {`Couldn't read ${step === "list" || !listing ? "the VPCs" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? count(listing.vpcs.length, "VPC") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.vpcs.filter(isWorthALook).length;
  const bill = listing.vpcs.reduce((sum, vpc) => sum + (vpc.monthly_cost ?? 0), 0);
  const cost = listing.metrics_read
    ? `${count(listing.metrics_read, "CloudWatch metric")} read (about ${monthlyMoney(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(listing.vpcs.length, "VPC")}</b>
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>{`about ${monthlyMoney(bill)} a month`}</span>
    </p>
  );
}

/** The worst problem in the region in a sentence, and the button to its VPC. */
function Banner({ vpcs }: { vpcs: ListedVpc[] }) {
  const inWindow = useInWindow();
  const leading = leadingVpc(vpcs);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) return null;
  const meaning = warning.points[0];
  return (
    <div class={`${VL_BANNER} ${RISE}`} role="note">
      <Icon of={TriangleAlert} />
      <p>
        <b class="tw:font-semibold">
          {`In ${leading.label}, `}
          <Prose parts={warning.headline} />
        </b>
        {". "}
        {meaning ? <Prose parts={meaning} /> : null}
      </p>
      <a class={GHOST} href={inWindow(bannerTarget(leading))}>
        {`Open ${leading.label}`}
      </a>
    </div>
  );
}

const SKELETON_ROWS = 6;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  const labelOf = useColumnLabel("traffic");
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={VL_HEAD}>
        {COLUMNS.map(({ column, label, align }) => (
          <span key={column} class={`${FL_COL} ${align}`}>
            {labelOf(column, label)}
          </span>
        ))}
      </div>
      <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={VL_ROW}>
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
  vpcs: ListedVpc[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ vpcs, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(vpcs);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-vl-find">
        Search the VPCs
      </label>
      <input
        id="aa-vl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a VPC: name, ID, range, subnet, what runs inside…"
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
  sorting: VpcSorting;
  onSort: (column: VpcSortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  const labelOf = useColumnLabel("traffic");
  return (
    <div class={VL_HEAD}>
      {COLUMNS.map(({ column, label, title, align }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? "↓" : "↑") : "";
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

function Who({ vpc }: { vpc: ListedVpc }) {
  const more = vpc.more_cidrs ? ` +${vpc.more_cidrs}` : "";
  return (
    <span class={FL_WHO}>
      <span class={FL_NAME}>
        <span class="aa-vl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate">
          {vpc.label}
        </span>
      </span>
      <span class={VL_META}>
        <span class="tw:font-mono">{`${vpc.cidr}${more}`}</span>
        {vpc.name ? <span class="tw:font-mono tw:truncate tw:min-w-0">{vpc.id}</span> : null}
        {vpc.is_default ? <span class={VL_TAG}>default</span> : null}
      </span>
    </span>
  );
}

function StatusPill({ vpc }: { vpc: ListedVpc }) {
  return (
    <span>
      <span class={`${FL_STATUS} aa-tone-${vpc.tone}`}>
        <span class={FL_STATUS_DOT} aria-hidden="true" />
        {vpc.status}
      </span>
      {vpc.why ? <span class={VL_SMALL}>{vpc.why}</span> : null}
    </span>
  );
}

/** What runs inside, a count per kind beside its icon. */
function Inside({ vpc }: { vpc: ListedVpc }) {
  if (!vpc.things.length) return <span class="tw:text-muted">—</span>;
  return (
    <span class="tw:flex tw:flex-wrap tw:gap-x-3 tw:gap-y-1">
      {vpc.things.map((thing) => (
        <span key={thing.kind} class={VL_THING}>
          <ThingIcon kind={thing.kind} />
          {thing.count.toLocaleString("en-US")}
          <span class={SR}>{thing.words}</span>
        </span>
      ))}
    </span>
  );
}

/** Its subnets as squares, a group per zone, and how many of the private ones get out. */
function Subnets({ vpc }: { vpc: ListedVpc }) {
  const { zones, more } = subnetSquares(vpc);
  return (
    <span>
      <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2.5 tw:gap-y-1" aria-hidden="true">
        {zones.map(({ zone, squares }) => (
          <span key={zone} class="tw:flex tw:gap-[3px]">
            {squares.map((square) => (
              <span
                key={square.key}
                class={`${VL_SQUARE} aa-tone-${square.tone || "none"}${square.isLivedIn ? " aa-lived" : ""}`}
              />
            ))}
          </span>
        ))}
        {more ? <span class="tw:text-[.76rem] tw:text-muted">{`+${more}`}</span> : null}
      </span>
      <span class={VL_SMALL}>{subnetWords(vpc)}</span>
    </span>
  );
}

const SPARK_WIDTH = 92;
const SPARK_HEIGHT = 24;
const SPARK_GAP = 1;
const LEAST_BAR = 1;

/** What its NAT gateways carried a day, the busiest day full height, and the total. */
function Traffic({ vpc }: { vpc: ListedVpc }) {
  if (!vpc.nat_gateways) return <span class="tw:text-muted tw:text-[.82rem]">{noNatWords(vpc)}</span>;
  const heights = dayHeights(vpc.trend);
  const width = (SPARK_WIDTH - SPARK_GAP * (heights.length - 1)) / Math.max(heights.length, 1);
  return (
    <span class="tw:flex tw:items-center tw:justify-between tw:gap-2">
      <svg
        class="aa-vl-spark tw:block tw:w-[92px] tw:h-6 tw:flex-none"
        viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
        aria-hidden="true"
      >
        {heights.map((share, day) => {
          const height = Math.max(share * SPARK_HEIGHT, LEAST_BAR);
          const left = day * (width + SPARK_GAP);
          return (
            <rect key={day} class="tw:fill-line-2" x={left} y={SPARK_HEIGHT - height} width={width} height={height} />
          );
        })}
      </svg>
      <span class={FL_NUM}>{gbWords(vpc.nat_gb)}</span>
    </span>
  );
}

function Cost({ vpc }: { vpc: ListedVpc }) {
  return (
    <span class={`${FL_NUM} tw:leading-tight`}>
      {monthlyMoney(vpc.monthly_cost)}
      {vpc.cost_note ? <span class="tw:block tw:text-[.72rem] tw:text-muted">{vpc.cost_note}</span> : null}
    </span>
  );
}

interface RowProps {
  vpc: ListedVpc;
  /** Whether the NAT traffic (and so the cost) has been asked for yet. */
  hasTraffic: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ vpc, hasTraffic, arrivingAt }: RowProps) {
  const inWindow = useInWindow();
  return (
    <li
      {...askable("VPC", vpc.ref, { key: "vpc" })}
      class={`${VL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={inWindow(vpcPage(vpc.ref))}>
        <span class={SR}>{`${vpc.label}: ${vpc.status}`}</span>
      </a>
      <Who vpc={vpc} />
      <StatusPill vpc={vpc} />
      <Inside vpc={vpc} />
      <Subnets vpc={vpc} />
      {hasTraffic ? (
        <>
          <Traffic vpc={vpc} />
          <Cost vpc={vpc} />
        </>
      ) : (
        <>
          <span class={`${SKEL} ${SHEEN}`} />
          <span class={`${SKEL} ${SHEEN}`} />
        </>
      )}
    </li>
  );
}

/** What the squares' colours mean, under the table. */
function Legend() {
  const marks = [
    { look: "aa-tone-ok aa-lived", words: "gets out through NAT" },
    { look: "aa-tone-bad aa-lived", words: "no way out" },
    { look: "aa-lived", words: "public, or endpoints only" },
    { look: "", words: "outline: nothing runs there" },
  ];
  return (
    <span class="aa-vl-legend tw:flex tw:flex-wrap tw:items-center tw:gap-x-3.5 tw:gap-y-1">
      {marks.map(({ look, words }) => (
        <span key={words} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <span class={`${VL_SQUARE} ${look}`} aria-hidden="true" />
          {words}
        </span>
      ))}
    </span>
  );
}

export function VpcList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useVpcList(days, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<VpcSorting>(FIRST_SORT);
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const vpcs = listing?.vpcs ?? [];
  const shown = useMemo(() => shownVpcs(vpcs, { chip, text, sorting }), [vpcs, chip, text, sorting]);
  useSays(listSays(vpcs, "VPCs"));
  const hasTraffic = Boolean(listing?.steps.includes("traffic"));
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;

  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="VPCs" />
          <h1>VPCs</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="vpc-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(VPC, VPC_LIST_PAGE, window)}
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
          <Banner vpcs={vpcs} />
          {vpcs.length ? (
            <SearchAndViews vpcs={vpcs} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={isStale ? "aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class="aa-fl-rows tw:m-0 tw:p-0 tw:list-none" aria-label="VPCs">
                  {shown.map((item, position) => (
                    <Row key={item.id} vpc={item} hasTraffic={hasTraffic} arrivingAt={isArriving ? position : null} />
                  ))}
                </ul>
              </div>
            ) : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="vpc">{emptyWords(listing, text, chip)}</Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
              </div>
            )}
          </div>
          {vpcs.length ? (
            <p class={VL_FOOT}>
              <span>{`Read ${readAgo(listing.read_at)}. A click opens the VPC's page · ${listing.region}`}</span>
              <Legend />
            </p>
          ) : null}
        </>
      ) : null}
    </ListFrame>
  );
}

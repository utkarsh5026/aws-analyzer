/**
 * Step Functions' state machine list (#/stepfunctions/machines): every state machine in the server's region, read in
 * two steps so the list shows at once and fills in (the state machines with their definitions, then CloudWatch's
 * numbers), each step's answer the whole list as far as it's read. A line each, kept short: its name and type, its
 * status in a word or two, executions, the share that didn't succeed, run time and cost a month. The views (all, worth
 * a look, healthy, and Express, logging off and not run when any is), the search and a click on a column header
 * filter and sort in the page, without asking again. A click shows the state machine at a glance beside the list
 * (‹ › and Esc), from the list alone, with the functions it calls; its Analyze button reads the state machine's page
 * (its verdict, numbers and findings) only when asked, and lists what to fix. Its name opens its page. Lambda's
 * function list (lambda/FunctionList.tsx) is its model, and the two share their look (listLook.ts).
 */

import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, RotateCw, ScanSearch, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ListedMachine, MachineList as Listing, MachineListStep } from "../../api/machines";
import type { MachinePage } from "../../api/stepfunctions";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { DAY_LIMITS } from "../../lib/apiPage";
import { askedDays, type DayWindow, daysWords, isUsual, lastDays, windowKey } from "../../lib/dayWindow";
import { isOld } from "../../lib/freshness";
import {
  analyzeAddress,
  chipCounts,
  FIRST_SORT,
  failureShare,
  failureSplit,
  glanceFacts,
  isWorthALook,
  listAddress,
  listTotals,
  type MachineSortColumn,
  type MachineSorting,
  machineStatus,
  monthlyMoney,
  nextSorting,
  nextStep,
  offeredChips,
  parseRemembered,
  READING_WORDS,
  REMEMBER_MOST_CHARS,
  rememberedKey,
  runTime,
  shortCount,
  shownMachines,
  stepLines,
  tookWords,
  totalWords,
  typeWord,
} from "../../lib/machineList";
import { MACHINES_PAGE, machinePage, machinePageForAction, STEPFUNCTIONS } from "../../lib/machinePage";
import { askable, listSays } from "../../lib/onScreen";
import { functionPage } from "../../lib/pages";
import { routeFor } from "../../lib/route";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { ListFrame, useInWindow, useListDays } from "../ListFrame";
import {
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
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { useEscape } from "../useEscape";
import { readAfresh, useRead } from "../useRead";
import { WatchLineButton } from "../watch/WatchButton";

/** The lists read this session, by their days, kept so coming back to the page shows one at once. */
const kept = new Map<string, Listing>();

/** The look's column class each column takes: its executions and failures sit where Lambda's calls and errors do. */
const COLUMN_CLASS: Record<MachineSortColumn, string> = {
  name: "name",
  problems: "problems",
  runs: "calls",
  failures: "errors",
  duration: "duration",
  cost: "cost",
};

const COLUMNS: { column: MachineSortColumn; label: string; title: string }[] = [
  { column: "name", label: "State machine", title: "Sort by name" },
  {
    column: "problems",
    label: "Status",
    title: "Problems first: failing, then warned, then the most executions that didn't succeed",
  },
  { column: "runs", label: "Runs", title: "Sort by executions started" },
  { column: "failures", label: "Failed", title: "Sort by the share of executions that didn't succeed" },
  { column: "duration", label: "Avg run", title: "Sort by the average run time" },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost" },
];

function columnClass(column: MachineSortColumn): string {
  return `aa-fl-c-${COLUMN_CLASS[column]}`;
}

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: MachineListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<MachineListStep, number>>;
  startedAt: number;
}

function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** The list from an earlier visit, kept in this browser; null when there's none (or storage is off). */
function remembered(): Listing | null {
  try {
    return parseRemembered(localStorage.getItem(rememberedKey("")));
  } catch {
    return null;
  }
}

/** Keeps a list read whole for the next visit, unless it's too big to keep or storage is off. */
function remember(listing: Listing): void {
  try {
    const text = JSON.stringify(listing);
    if (text.length <= REMEMBER_MOST_CHARS) localStorage.setItem(rememberedKey(""), text);
  } catch {
    // A full or blocked storage only means the next visit reads from the start.
  }
}

/**
 * The list, read step by step: each answer replaces the one before, and is kept for the session; one read over a
 * minute ago is shown while it's read again. A first visit this session starts from the list kept from the last visit,
 * if there's one, shown until the first step comes back.
 */
function useMachineList(days: DayWindow, refreshed: number): Reading {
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
    const before = kept.get(key) ?? null;
    const isOutdated = before !== null && isOld(before.read_at, Date.now());
    const refresh = refreshed > 0 || isOutdated;
    const read = async () => {
      const inSession = refresh ? null : before;
      let listing = before ?? atFirst();
      let isRemembered = !inSession && listing !== null;
      let step: MachineListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<MachineListStep, number>> = {};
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

/** What reading CloudWatch cost: 'about $0.04', 'under $0.01'. */
function readCost(dollars: number): string {
  const money = monthlyMoney(dollars);
  return money.startsWith("<") ? `under ${money.slice(1)}` : `about ${money}`;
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

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step, error, isRemembered } = reading;
  if (error) {
    return (
      <SmallTrouble class={FL_LINE}>
        {`Couldn't read ${step === "list" || !listing ? "the state machines" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? count(listing.machines.length, "state machine") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.machines.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (${readCost(listing.read_cost)})`
    : "";
  const totals = listTotals(listing.machines);
  return (
    <p class={FL_LINE} title={cost}>
      <span>{count(listing.machines.length, "state machine")}</span>
      <span>{listing.region}</span>
      {worth ? <span class="aa-fl-worth tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : null}
      {!worth && listing.machines.length ? <span>all healthy</span> : null}
      {totals ? totalWords(totals, listing).map((words) => <span key={words}>{words}</span>) : null}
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
  machines: ListedMachine[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ machines, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(machines);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-ml-find">
        Search the state machines
      </label>
      <input
        id="aa-ml-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a state machine: name, type, a function it calls…"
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
  sorting: MachineSorting;
  onSort: (column: MachineSortColumn) => void;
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

/** The failure share's tone: red once it's failing, amber for a few. */
function failureTone(machine: ListedMachine): string {
  if (machine.tone === "bad") return "bad";
  return machine.unsuccessful ? "warn" : "";
}

/** A state machine's status as a pill: a dot and a word or two, coloured by how bad it is. */
function StatusPill({ machine }: { machine: ListedMachine }) {
  const status = machineStatus(machine);
  return (
    <span class={`${FL_STATUS} aa-tone-${status.tone || "unread"}`}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {status.label}
    </span>
  );
}

/** What the line under a name says: its type and how many states, or why it couldn't be described. */
function kindLine(machine: ListedMachine): string {
  if (machine.describe_error) return "Couldn't read its definition";
  return machine.states ? `${typeWord(machine)} · ${count(machine.states, "state")}` : typeWord(machine);
}

interface RowProps {
  machine: ListedMachine;
  isOpen: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
  onOpen: () => void;
}

function Row({ machine, isOpen, arrivingAt, onOpen }: RowProps) {
  const inWindow = useInWindow();
  const tone = failureTone(machine);
  return (
    <li
      {...askable("state machine", machine.name, { key: "state_machine" })}
      class={`${FL_ROW}${isOpen ? " aa-on" : ""}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <button
        type="button"
        class={FL_OPEN}
        aria-expanded={isOpen}
        aria-label={`${machine.name}: ${machineStatus(machine).label}`}
        onClick={onOpen}
      />
      <span class={FL_WHO}>
        <span class={FL_NAME}>
          <a href={inWindow(machinePage(machine.name))}>{machine.name}</a>
          <WatchLineButton href={machinePage(machine.name)} />
        </span>
        <span class={`${FL_RT}${machine.describe_error ? " aa-tone-bad" : ""}`}>{kindLine(machine)}</span>
      </span>
      <span class="aa-fl-c-problems">
        <StatusPill machine={machine} />
      </span>
      {machine.started === null ? (
        COLUMNS.slice(2).map(({ column }) => <span key={column} class={`${SKEL} ${SHEEN} ${columnClass(column)}`} />)
      ) : (
        <>
          <span class={`${FL_NUM} ${columnClass("runs")}`}>{shortCount(machine.started)}</span>
          <span
            class={`${FL_NUM} ${columnClass("failures")}${tone ? ` aa-tone-${tone}` : ""}`}
            title={failureSplit(machine) || undefined}
          >
            {failureShare(machine)}
          </span>
          <span class={`${FL_NUM} ${columnClass("duration")}`}>{runTime(machine.avg_ms)}</span>
          <span class={`${FL_NUM} ${columnClass("cost")}`}>{monthlyMoney(machine.monthly_cost)}</span>
        </>
      )}
    </li>
  );
}

function findingTone(level: string): string {
  if (level === "bad") return "bad";
  return level === "warn" ? "warn" : "idle";
}

/** Where a finding's link goes: the tab its first call names, else the state machine's page. */
function findingTarget(page: MachinePage, finding: MachinePage["findings"][number]): string {
  const names = [page.machine.name, page.machine.arn];
  for (const action of finding.actions) {
    const target = machinePageForAction(names, action, page);
    if (target) return target;
  }
  return machinePage(page.machine.name);
}

/**
 * Analyze: nothing is read until it's pressed. Then the state machine's page (its verdict, CloudWatch's days and its
 * newest executions), and what's worth fixing, a line each, linking to the tab that shows it. Kept for the session,
 * so the same state machine analyzed again shows at once.
 */
function Analysis({ name }: { name: string }) {
  const days = useListDays();
  const inWindow = useInWindow();
  const [isAsked, setAsked] = useState(false);
  const address = analyzeAddress(name, days);
  const read = useRead<MachinePage>(isAsked ? address : null);
  if (!isAsked) {
    return (
      <div class={FL_ANALYZE}>
        <button type="button" class={FL_ANALYZE_GO} onClick={() => setAsked(true)}>
          <Icon of={ScanSearch} />
          Analyze
        </button>
        <a class={GHOST} href={inWindow(machinePage(name, "executions"))}>
          Executions
        </a>
        <a class={GHOST} href={inWindow(machinePage(name, "failures"))}>
          Failures
        </a>
        <p class="aa-fl-hint tw:[flex-basis:100%] tw:mt-0.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.8rem]">
          {`Reads its definition, ${daysWords(days)} of numbers and its newest executions, then says what's worth fixing.`}
        </p>
      </div>
    );
  }
  if (read.reading || (!read.data && !read.error)) {
    return (
      <div class={FL_ANALYZING} role="status">
        <span class={FL_BAR} aria-hidden="true" />
        <span>Reading its definition, numbers and executions…</span>
      </div>
    );
  }
  if (read.error || !read.data) {
    return (
      <div class={FL_ANALYZING}>
        <SmallTrouble class={FL_LINE}>{`Couldn't analyze it: ${read.error}`}</SmallTrouble>
        <button type="button" class={GHOST} onClick={() => readAfresh(address)}>
          Try again
        </button>
      </div>
    );
  }
  const page = read.data;
  const findings = page.findings;
  return (
    <section class={FL_FIXES} aria-label="What to fix">
      <div class="aa-fl-fixes-head tw:flex tw:items-baseline tw:justify-between tw:gap-2.5 tw:mb-1">
        <h3>{findings.length ? `${count(findings.length, "thing")} worth fixing` : "Nothing to fix"}</h3>
        <button type="button" class={LINK_BUTTON} onClick={() => readAfresh(address)}>
          Check again
        </button>
      </div>
      {findings.length ? (
        <ul>
          {findings.map((finding) => (
            <li key={finding.message}>
              <a href={findingTarget(page, finding)}>
                <span class={`${FL_STATUS_DOT} aa-tone-${findingTone(finding.level)}`} aria-hidden="true" />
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
          Its definition and numbers show nothing worth fixing.
        </p>
      )}
      <a class={FL_DEEPER} href={inWindow(machinePage(name))}>
        See the full analysis
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

/** The functions and state machines its states call, each a link to its page. */
function Calls({ machine }: { machine: ListedMachine }) {
  const called = [
    ...machine.functions.map((name) => ({ name, href: functionPage(name) })),
    ...machine.children.map((name) => ({ name, href: machinePage(name) })),
  ];
  return (
    <p class="aa-fl-callers tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:text-[.85rem]">
      <span class="aa-fl-callers-label tw:text-muted tw:mr-1">Calls</span>
      {called.length ? (
        called.map((each) => (
          <a
            key={each.href}
            href={each.href}
            class="aa-fl-caller tw:py-0.5 tw:px-[9px] tw:rounded-lg tw:bg-paper-2 tw:font-mono tw:text-[.8rem]"
          >
            {each.name}
          </a>
        ))
      ) : (
        <span class={QUIET}>No Lambda function or other state machine</span>
      )}
    </p>
  );
}

interface PanelProps {
  machine: ListedMachine;
  days: DayWindow;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function MachinePanel({ machine, days, place, total, onStep, onClose }: PanelProps) {
  const inWindow = useInWindow();
  useEscape(onClose);
  const split = failureSplit(machine);
  const summary = machine.headline || machine.description || machine.describe_error;
  return (
    <aside class={FL_PANEL} aria-label={`${machine.name} at a glance`}>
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
          <a href={inWindow(machinePage(machine.name))}>{machine.name}</a>
        </h2>
        <StatusPill machine={machine} />
      </div>
      <p class="aa-fl-summary tw:-mt-1.5 tw:mx-0 tw:mb-0 tw:text-muted tw:leading-[1.55]">
        {summary || kindLine(machine)}
        {split ? <span class="tw:block tw:mt-1">{`In ${lastDays(days)}: ${split}.`}</span> : null}
      </p>
      <dl class={FL_FACTS}>
        {glanceFacts(machine, days).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <Calls machine={machine} />
      <Analysis key={machine.arn} name={machine.name} />
    </aside>
  );
}

function emptyWords(listing: Listing, text: string, chip: string): string {
  if (!listing.machines.length) return `No state machines in ${listing.region || "this region"}.`;
  if (text) return `No state machine matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  if (chip === "express") return "None of them is an Express workflow.";
  if (chip === "nologs") return "Every state machine keeps execution logs.";
  if (chip === "notrun") return "Every state machine ran in these days.";
  return chip === "healthy"
    ? "None of them is healthy yet."
    : "Nothing is worth a look: every state machine is healthy.";
}

export function MachineList({ service, args }: { service: Service; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useMachineList(days, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<MachineSorting>(FIRST_SORT);
  const [picked, setPicked] = useState("");
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const machines = listing?.machines ?? [];
  const shown = useMemo(() => shownMachines(machines, { chip, text, sorting }), [machines, chip, text, sorting]);
  useSays(listSays(machines, "state machines"));
  const place = shown.findIndex((machine) => machine.arn === picked);
  const open = shown[place];
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;
  const bodyClass = `${FL_BODY}${open ? " aa-with-panel" : ""}${isStale ? " aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}`;

  return (
    <ListFrame days={days} limits={DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="State machines" />
          <h1>State machines</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <DaysPicker
            id="machine-list-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => routeFor(STEPFUNCTIONS, MACHINES_PAGE, window)}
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
          {listing.machines.length ? (
            <SearchAndViews machines={machines} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={bodyClass}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class={FL_ROWS} aria-label="State machines">
                  {shown.map((machine, position) => (
                    <Row
                      key={machine.arn}
                      machine={machine}
                      isOpen={machine.arn === picked}
                      arrivingAt={isArriving ? position : null}
                      onOpen={() => setPicked(machine.arn === picked ? "" : machine.arn)}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="stepfunctions">{emptyWords(listing, text, chip)}</Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
              </div>
            )}
            {open ? (
              <MachinePanel
                machine={open}
                days={listing}
                place={place}
                total={shown.length}
                onStep={(step) => setPicked(shown[place + step]?.arn ?? picked)}
                onClose={() => setPicked("")}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </ListFrame>
  );
}

/**
 * Lambda's function list, which is Lambda's page (#/lambda_functions, or #/lambda_functions/list?region=...): every function in the region, or every region,
 * read in three steps so the list shows at once and fills in (the functions, then CloudWatch's numbers, then who may
 * call each), each step's answer the whole list as far as it's read. A line each, kept short: its name and runtime,
 * its status in a word or two, calls, errors, run time and cost a month. The views (all, worth a look, healthy), the
 * search and a click on a column header filter and sort in the page, without asking again. A click shows the function
 * at a glance beside the list (‹ › and Esc), from the list alone; its Analyze button reads the function's page (its
 * settings, triggers and numbers) only when asked, and lists what to fix. Its name opens its page. When some functions
 * are on a runtime past or near end of support, a banner above the list says how many, when Lambda stops updating them
 * and which to move first, and its Show them picks the Old runtime view. Once the third step is read, a function AWS
 * Compute Optimizer suggests a smaller size for shows the saving under its cost ("AWS: −$31.20"), and the Can save view
 * keeps those. Functions ticked open together in the code editor. Running now, asked for with its button, shows what ran in the last 10 minutes in your own region.
 */

import {
  Activity,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Code2,
  History,
  RotateCw,
  ScanSearch,
  X,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { FunctionPage } from "../../api/function";
import type { ListedFunction, FunctionList as Listing, ListStep, RuntimeNotice } from "../../api/functions";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { functionLabel, MOST_FUNCTIONS } from "../../lib/codeWorkspace";
import { askedDays, type DayWindow, daysWords, isUsual, keptWindow, windowKey } from "../../lib/dayWindow";
import { readDenied } from "../../lib/denied";
import {
  analyzeAddress,
  CAN_SAVE_CHIP,
  chipCounts,
  EVERY_REGION,
  errorShare,
  FIRST_SORT,
  functionCounts,
  functionStatus,
  glanceFacts,
  isWorthALook,
  LIST_DAY_LIMITS,
  listAddress,
  listPage,
  monthlyMoney,
  nextSorting,
  nextStep,
  OLD_RUNTIME_CHIP,
  offeredChips,
  parseRemembered,
  READING_WORDS,
  REMEMBER_MOST_CHARS,
  rememberedKey,
  runTime,
  type SortColumn,
  type Sorting,
  savingLine,
  shortCount,
  shownFunctions,
  stepLines,
  tookWords,
} from "../../lib/functionList";
import { askable, listSays } from "../../lib/onScreen";
import { functionPage, pageForAction } from "../../lib/pages";
import { readPasted } from "../../lib/pasted";
import { regionWords } from "../../lib/regions";
import { parseRoute } from "../../lib/route";
import { catalog, openInCodeEditor } from "../../state";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { ListFrame, useInWindow, useListDays } from "../ListFrame";
import { LiveActivity } from "../LiveActivity";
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
import { SmallTrouble, Trouble } from "../nim/Said";
import { RegionPicker, RegionTag } from "../RegionPicker";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { WatchLineButton } from "../watch/WatchButton";

const kept = new Map<string, Listing>();
const COLUMNS: { column: SortColumn; label: string; title: string }[] = [
  { column: "name", label: "Function", title: "Sort by name" },
  { column: "problems", label: "Status", title: "Problems first: failing, then warned, then the most failed calls" },
  { column: "calls", label: "Calls", title: "Sort by calls" },
  { column: "errors", label: "Errors", title: "Sort by the share of calls that failed" },
  { column: "duration", label: "Avg run", title: "Sort by the average run time" },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost" },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: ListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<ListStep, number>>;
  startedAt: number;
}

function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** The region's list from an earlier visit, kept in this browser; null when there's none (or storage is off). */
function remembered(region: string): Listing | null {
  try {
    return parseRemembered(localStorage.getItem(rememberedKey(region)));
  } catch {
    return null;
  }
}

/** Keeps a list read whole for the next visit, unless it's too big to keep or storage is off. */
function remember(region: string, listing: Listing): void {
  try {
    const text = JSON.stringify(listing);
    if (text.length <= REMEMBER_MOST_CHARS) localStorage.setItem(rememberedKey(region), text);
  } catch {
    // A full or blocked storage only means the next visit reads from the start.
  }
}

/**
 * The region's list, read step by step: each answer replaces the one before, and is kept for the session. A region
 * this session hasn't read yet starts from the list kept from the last visit, if there's one, shown until the first
 * step comes back.
 */
function useFunctionList(region: string, days: DayWindow, refreshed: number): Reading {
  const key = `${region}|${windowKey(days)}`;
  const atFirst = () => (isUsual(days, LIST_DAY_LIMITS) ? remembered(region) : null);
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
      let step: ListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<ListStep, number>> = {};
      let startedAt = Date.now();
      setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      while (step && isCurrent) {
        try {
          listing = await api<Listing>(listAddress(region, step, refresh && step === "list", days));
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
        if (!step && isUsual(days, LIST_DAY_LIMITS)) remember(region, listing);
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

function RegionPick({ region, listing }: { region: string; listing: Listing | null }) {
  const choices = listing?.region_choices ?? [];
  const yours = choices[0] ?? catalog.value?.region ?? "";
  const counts = functionCounts(kept.values());
  return (
    <RegionPicker
      label="Region"
      id="aa-fl-region"
      value={region}
      yours={yours}
      choices={choices.length ? choices : undefined}
      allowAll
      counts={counts}
      countWord="function"
      onPick={(picked) => {
        location.hash = listPage(picked, keptWindow(parseRoute(location.hash).args));
      }}
    />
  );
}

/** Whether the list shows the server's own region, the one its live stream reads. */
function isOwnRegion(region: string, listing: Listing | null): boolean {
  const own = listing?.region_choices[0] ?? catalog.value?.region ?? "";
  return !region || region === own;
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

/** The three steps the list is read in, each read, being read (with its seconds) or still to come. */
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
        {`Couldn't read ${step === "list" || !listing ? "the functions" : "all of it"}: ${error}`}
      </SmallTrouble>
    );
  }
  if (step) {
    const shown = listing ? count(listing.functions.length, "function") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.functions.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (${readCost(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>{count(listing.functions.length, "function")}</span>
      {worth ? <span class="aa-fl-worth tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : null}
      {!worth && listing.functions.length ? <span>all healthy</span> : null}
      <span>{`read ${readAgo(listing.read_at)}`}</span>
    </p>
  );
}

const SKELETON_ROWS = 8;

/** The line's left edge, wide enough for a checkbox. */
const ROOM_TO_TICK = "tw:pl-10!";

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={`${FL_HEAD} ${ROOM_TO_TICK}`}>
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`${FL_COL} aa-fl-c-${column}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={`${FL_ROW} ${ROOM_TO_TICK}`} style={{ "--aa-row": row }}>
            <span class={FL_WHO}>
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span
                class={`${SKEL} ${SHEEN} aa-skel-thin tw:[.aa-fl-who_&:is(html_*)]:h-2 tw:[.aa-fl-who_&]:opacity-70`}
                style={{ width: `${25 + ((row * 23) % 20)}%` }}
              />
            </span>
            <span class={`${SKEL} ${SHEEN} aa-fl-c-problems`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-calls`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-errors`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-duration`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-cost`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The note that says AWS refused to list the functions, when that's why there are none. */
function refusedNote(listing: Listing) {
  return listing.functions.length ? undefined : listing.notes.find((note) => readDenied(note.message));
}

function Notes({ listing }: { listing: Listing }) {
  if (!listing.notes.length) return null;
  const refused = refusedNote(listing);
  if (refused) return <Trouble>{refused.message}</Trouble>;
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

const FL_SAVING = "aa-fl-saving tw:block tw:text-[.74rem] tw:font-medium tw:text-ok tw:whitespace-nowrap";

const FL_RUNTIMES = [
  "aa-fl-runtimes tw:flex tw:flex-wrap tw:items-center tw:gap-[10px_18px] tw:m-0 tw:py-3 tw:border-y tw:border-line-2",
].join(" ");
const FL_RUNTIMES_WORDS = "aa-fl-runtimes-words tw:flex-1 tw:min-w-[260px] tw:m-0 tw:text-[.88rem] tw:leading-normal";
const FL_RUNTIMES_ICON = ["aa-fl-runtimes-icon tw:shrink-0 tw:text-warn tw:[.aa-tone-bad_&]:text-bad"].join(" ");

interface RuntimesProps {
  notice: RuntimeNotice;
  isShowing: boolean;
  onShow: () => void;
}

function RuntimeBanner({ notice, isShowing, onShow }: RuntimesProps) {
  return (
    <section class={`${FL_RUNTIMES} aa-tone-${notice.tone}`} aria-label="Runtimes">
      <span class={FL_RUNTIMES_ICON}>
        <Icon of={History} />
      </span>
      <p class={FL_RUNTIMES_WORDS}>
        <b>{notice.headline}.</b> <span class="tw:text-muted">{notice.detail}</span>
      </p>
      {isShowing ? null : (
        <button type="button" class={GHOST} onClick={onShow}>
          Show them
        </button>
      )}
    </section>
  );
}

interface ViewsProps {
  functions: ListedFunction[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ functions, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(functions);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-fl-find">
        Search the functions
      </label>
      <input
        id="aa-fl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a function: name, runtime, trigger…"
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
  sorting: Sorting;
  onSort: (column: SortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  return (
    <div class={`${FL_HEAD} ${ROOM_TO_TICK}`}>
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? " ↓" : " ↑") : "";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} aa-fl-c-${column}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow.trim()} ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

/** What a function's page is named by: its name, or its ARN when the list holds every region (a page reads one). */
function pageName(fn: ListedFunction, isMulti: boolean): string {
  return isMulti ? fn.arn : fn.name;
}

function errorTone(fn: ListedFunction): string {
  if (fn.error_level === "warn") return "bad";
  return fn.error_level ? "warn" : "";
}

/** A function's status as a pill: a dot and a word or two, coloured by how bad it is. */
function StatusPill({ fn }: { fn: ListedFunction }) {
  const status = functionStatus(fn);
  return (
    <span class={`${FL_STATUS} aa-tone-${status.tone || "unread"}`}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {status.label}
    </span>
  );
}

const TICKING = "tw:group";
const TICK = [
  "aa-fl-tick tw:absolute tw:left-0 tw:top-0 tw:bottom-0 tw:grid tw:place-items-center tw:w-9 tw:cursor-pointer",
  "tw:pointer-events-auto! tw:opacity-40 tw:group-hover:opacity-100 tw:focus-within:opacity-100",
  "tw:has-[:checked]:opacity-100 tw:[.aa-ticking_&]:opacity-100 tw:[&_input]:m-0 tw:[&_input]:w-4 tw:[&_input]:h-4",
  "tw:[&_input]:[accent-color:var(--accent)] tw:[&_input]:cursor-pointer",
].join(" ");
const TICKED_BAR = [
  "aa-fl-ticked tw:fixed tw:left-[50%] tw:bottom-6 tw:z-4 tw:flex tw:items-center tw:gap-3 tw:max-w-[min(760px,90vw)]",
  "tw:py-2.5 tw:pr-2.5 tw:pl-4.5 tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:text-[.88rem]",
  "tw:[translate:-50%_0] tw:[box-shadow:0_10px_34px_rgb(0_0_0_/_18%)] tw:whitespace-nowrap",
  "tw:motion-safe:[animation:aa-tip-in_.16s_ease-out]",
].join(" ");
const TICKED_GO = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1.5 tw:px-3.5 tw:border-0 tw:rounded-lg tw:bg-accent tw:text-surface!",
  "tw:[font:600_.85rem_var(--sans)] tw:cursor-pointer tw:disabled:opacity-50 tw:disabled:cursor-default",
].join(" ");

/** The functions ticked, and the way to read their code together. */
function TickedBar({ names, onClear }: { names: string[]; onClear: () => void }) {
  const isTooMany = names.length > MOST_FUNCTIONS;
  const count = `${names.length} ${names.length === 1 ? "function" : "functions"} picked`;
  return (
    <section class={TICKED_BAR} aria-label="Functions picked">
      <strong>{count}</strong>
      <span class={`${QUIET} tw:min-w-0 tw:overflow-hidden tw:text-ellipsis`}>
        {isTooMany ? `The code editor holds ${MOST_FUNCTIONS} at most` : names.map(functionLabel).join(", ")}
      </span>
      <button
        type="button"
        class={TICKED_GO}
        disabled={isTooMany}
        onClick={() => openInCodeEditor({ with: names.join(","), fn: names[0] ?? "" })}
      >
        <Icon of={Code2} />
        Open in the code editor
      </button>
      <button type="button" class={GHOST} onClick={onClear}>
        Clear
      </button>
    </section>
  );
}

interface RowProps {
  fn: ListedFunction;
  isMulti: boolean;
  isOpen: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
  onOpen: () => void;
  isTicked: boolean;
  onTick: () => void;
}

function Row({ fn, isMulti, isOpen, arrivingAt, onOpen, isTicked, onTick }: RowProps) {
  const inWindow = useInWindow();
  const share = errorShare(fn);
  const tone = errorTone(fn);
  return (
    <li
      {...askable("function", fn.name)}
      class={`${FL_ROW} ${TICKING} ${ROOM_TO_TICK}${isOpen ? " aa-on" : ""}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <button
        type="button"
        class={FL_OPEN}
        aria-expanded={isOpen}
        aria-label={`${fn.name}: ${functionStatus(fn).label}`}
        onClick={onOpen}
      />
      <label class={TICK}>
        <input type="checkbox" checked={isTicked} aria-label={`Pick ${fn.name} to read its code`} onChange={onTick} />
      </label>
      <span class={FL_WHO}>
        <span class={FL_NAME}>
          <a href={inWindow(functionPage(pageName(fn, isMulti)))}>{fn.name}</a>
          {isMulti ? <RegionTag code={fn.region} codeOnly /> : null}
          <WatchLineButton href={functionPage(pageName(fn, isMulti))} />
        </span>
        <span class={`${FL_RT} aa-tone-${fn.runtime_tone}`}>{fn.runtime_label}</span>
      </span>
      <span class="aa-fl-c-problems">
        <StatusPill fn={fn} />
      </span>
      {fn.calls === null ? (
        <>
          <span class={`${SKEL} ${SHEEN} aa-fl-c-calls`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-errors`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-duration`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-cost`} />
        </>
      ) : (
        <>
          <span class={`${FL_NUM} aa-fl-c-calls`}>{shortCount(fn.calls)}</span>
          <span class={`${FL_NUM} aa-fl-c-errors${tone ? ` aa-tone-${tone}` : ""}`}>{share}</span>
          <span class={`${FL_NUM} aa-fl-c-duration`}>{runTime(fn.avg_ms)}</span>
          <span class={`${FL_NUM} aa-fl-c-cost`}>
            {monthlyMoney(fn.monthly_cost)}
            {savingLine(fn) ? (
              <small class={FL_SAVING} title={fn.suggestion?.headline}>
                {savingLine(fn)}
              </small>
            ) : null}
          </span>
        </>
      )}
    </li>
  );
}

function findingTone(level: string): string {
  if (level === "bad") return "bad";
  return level === "warn" ? "warn" : "idle";
}

/** Where a finding's link goes: the tab its first call names, else the function's page. */
function findingTarget(name: string, finding: FunctionPage["findings"][number]): string {
  for (const action of finding.actions) {
    const target = pageForAction(name, action);
    if (target) return target;
  }
  return functionPage(name);
}

/**
 * Analyze: nothing is read until it's pressed. Then the function's page (its settings, triggers, log group and
 * CloudWatch's days), and what's worth fixing, a line each, linking to the tab that shows it. Kept for the session,
 * so the same function analyzed again shows at once.
 */
function Analysis({ name }: { name: string }) {
  const days = useListDays();
  const inWindow = useInWindow();
  const [isAsked, setAsked] = useState(false);
  const read = useRead<FunctionPage>(isAsked ? analyzeAddress(name, days) : null);
  if (!isAsked) {
    return (
      <div class={FL_ANALYZE}>
        <button type="button" class={FL_ANALYZE_GO} onClick={() => setAsked(true)}>
          <Icon of={ScanSearch} />
          Analyze
        </button>
        <a class={GHOST} href={functionPage(name, "logs")}>
          Logs
        </a>
        <a class={GHOST} href={functionPage(name, "code")}>
          Code
        </a>
        <p class="aa-fl-hint tw:[flex-basis:100%] tw:mt-0.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.8rem]">
          {`Reads its settings, triggers and ${daysWords(days)} of numbers, then says what's worth fixing.`}
        </p>
      </div>
    );
  }
  if (read.reading || (!read.data && !read.error)) {
    return (
      <div class={FL_ANALYZING} role="status">
        <span class={FL_BAR} aria-hidden="true" />
        <span>Reading its settings, triggers and numbers…</span>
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
  const findings = read.data.findings;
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
              <a href={findingTarget(name, finding)}>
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
          Its settings and numbers show nothing worth fixing.
        </p>
      )}
      <a class={FL_DEEPER} href={inWindow(functionPage(name))}>
        See the full analysis
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

interface PanelProps {
  fn: ListedFunction;
  isMulti: boolean;
  days: DayWindow;
  hasCallers: boolean;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function FunctionPanel({ fn, isMulti, days, hasCallers, place, total, onStep, onClose }: PanelProps) {
  const inWindow = useInWindow();
  useEscape(onClose);
  const name = pageName(fn, isMulti);
  const summary = fn.headline || fn.description;
  let callers: ComponentChildren = <span class={QUIET}>Reading…</span>;
  if (hasCallers && fn.triggers.length) {
    callers = fn.triggers.map((trigger) => (
      <span key={trigger} class="aa-fl-caller tw:py-0.5 tw:px-[9px] tw:rounded-lg tw:bg-paper-2">
        {trigger}
      </span>
    ));
  } else if (hasCallers) {
    callers = <span class={QUIET}>Nothing found: it's called directly</span>;
  }
  return (
    <aside class={FL_PANEL} aria-label={`${fn.name} at a glance`}>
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
        <span class="aa-s3-gap tw:flex-1 tw:[.aa-s3-search_&]:hidden" />
        <button type="button" class={GHOST} onClick={onClose} title="Close (Esc)" aria-label="Close">
          <Icon of={X} alone />
        </button>
      </div>
      <div class="aa-fl-panel-title tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_12px]">
        <h2>
          <a href={inWindow(functionPage(name))}>{fn.name}</a>
        </h2>
        <StatusPill fn={fn} />
      </div>
      <p class="aa-fl-summary tw:-mt-1.5 tw:mx-0 tw:mb-0 tw:text-muted tw:leading-[1.55]">
        {summary || `${fn.runtime_label} · ${fn.architecture}${isMulti ? ` · ${fn.region}` : ""}`}
      </p>
      <dl class={FL_FACTS}>
        {glanceFacts(fn, days).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <p class="aa-fl-callers tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:text-[.85rem]">
        <span class="aa-fl-callers-label tw:text-muted tw:mr-1">Called by</span>
        {callers}
      </p>
      <Analysis key={fn.arn} name={name} />
    </aside>
  );
}

function emptyWords(listing: Listing, text: string, chip: string): string {
  if (!listing.functions.length) {
    const where = listing.region === EVERY_REGION ? "any region" : (listing.regions[0] ?? "this region");
    return `No Lambda functions in ${where}.`;
  }
  const pasted = readPasted(text);
  if (pasted?.region && listing.region !== EVERY_REGION && !listing.regions.includes(pasted.region)) {
    return `That address is in ${regionWords(pasted.region)}, which this list hasn't read: pick it in the region menu.`;
  }
  if (text) return `No function matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  if (chip === OLD_RUNTIME_CHIP) return "No function is on a runtime past or near end of support.";
  if (chip === CAN_SAVE_CHIP) return "AWS suggests no smaller size for any of them.";
  return chip === "healthy" ? "None of them is healthy yet." : "Nothing is worth a look: every function is healthy.";
}

export function FunctionList({ service, args }: { service: Service; args: Record<string, string> }) {
  const region = args.region ?? "";
  const days = askedDays(args, LIST_DAY_LIMITS);
  const [refreshed, setRefreshed] = useState(0);
  const reading = useFunctionList(region, days, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);
  const [picked, setPicked] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [isLiveAsked, setLiveAsked] = useState(false);
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const functions = listing?.functions ?? [];
  const shown = useMemo(() => shownFunctions(functions, { chip, text, sorting }), [functions, chip, text, sorting]);
  useSays(listSays(functions, "functions"));
  const place = shown.findIndex((fn) => fn.arn === picked);
  const open = shown[place];
  const isMulti = region === EVERY_REGION;
  const isReading = Boolean(reading.step) && !reading.error;
  const canWatch = isOwnRegion(region, listing);
  const isStale = reading.isRemembered && isReading;
  const bodyClass = `${FL_BODY}${open ? " aa-with-panel" : ""}${isStale ? " aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}`;

  const tick = (name: string) =>
    setTicked((now) => (now.includes(name) ? now.filter((each) => each !== name) : [...now, name]));

  useEffect(() => {
    setPicked("");
    setTicked([]);
  }, [region]);

  return (
    <ListFrame days={days} limits={LIST_DAY_LIMITS}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} />
          <h1>Functions</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <RegionPick region={region} listing={listing} />
          {canWatch ? (
            <button
              type="button"
              class={GHOST}
              aria-expanded={isLiveAsked}
              title="What ran in the last 10 minutes, kept up to date (reads CloudWatch every minute)"
              onClick={() => setLiveAsked(!isLiveAsked)}
            >
              <Icon of={Activity} />
              {isLiveAsked ? "Hide running now" : "Running now"}
            </button>
          ) : null}
          <DaysPicker
            id="function-list-days"
            days={days}
            limits={LIST_DAY_LIMITS}
            hrefFor={(window) => listPage(region, window)}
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
      {canWatch && isLiveAsked ? <LiveActivity /> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          {listing.runtimes ? (
            <RuntimeBanner
              notice={listing.runtimes}
              isShowing={chip === OLD_RUNTIME_CHIP}
              onShow={() => setChip(OLD_RUNTIME_CHIP)}
            />
          ) : null}
          {listing.functions.length ? (
            <SearchAndViews functions={functions} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={bodyClass}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class={`${FL_ROWS}${ticked.length ? " aa-ticking" : ""}`} aria-label="Functions">
                  {shown.map((fn, position) => (
                    <Row
                      key={fn.arn}
                      fn={fn}
                      isMulti={isMulti}
                      isOpen={fn.arn === picked}
                      arrivingAt={isArriving ? position : null}
                      onOpen={() => setPicked(fn.arn === picked ? "" : fn.arn)}
                      isTicked={ticked.includes(pageName(fn, isMulti))}
                      onTick={() => tick(pageName(fn, isMulti))}
                    />
                  ))}
                </ul>
              </div>
            ) : refusedNote(listing) ? null : (
              <div class={FL_EMPTY}>
                {text ? (
                  <Puzzled service="lambda_functions">{emptyWords(listing, text, chip)}</Puzzled>
                ) : (
                  emptyWords(listing, text, chip)
                )}
                {!functions.length && !isMulti ? (
                  <>
                    {" Expected some? "}
                    <a class="tw:[&:is(html_*)]:text-accent" href={listPage(EVERY_REGION, keptWindow(args))}>
                      Look in every region
                    </a>
                  </>
                ) : null}
              </div>
            )}
            {open ? (
              <FunctionPanel
                fn={open}
                isMulti={isMulti}
                days={listing}
                hasCallers={listing.steps.includes("extras")}
                place={place}
                total={shown.length}
                onStep={(step) => setPicked(shown[place + step]?.arn ?? picked)}
                onClose={() => setPicked("")}
              />
            ) : null}
          </div>
          {ticked.length ? <TickedBar names={ticked} onClear={() => setTicked([])} /> : null}
        </>
      ) : null}
    </ListFrame>
  );
}

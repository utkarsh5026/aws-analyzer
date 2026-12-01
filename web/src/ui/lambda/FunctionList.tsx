/**
 * Lambda's function list (#/lambda_functions/list?region=...): every function in the region, or every region,
 * read in three steps so the list shows at once and fills in (the functions, then CloudWatch's numbers, then who may
 * call each), each step's answer the whole list as far as it's read. A line each: its health dot, name, runtime and
 * what's wrong (else its description), its calls a day for 14 days, calls, errors, run time, cost a month, when it was
 * last called and its warnings. Chips, the search and a click on a column header filter and sort in the page, without
 * asking again. A click opens the function's findings in a panel beside the list (‹ › and Esc), and its name its page.
 */

import { Check, ChevronLeft, ChevronRight, CircleAlert, RotateCw, TriangleAlert, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ListedFunction, FunctionList as Listing, ListStep } from "../../api/functions";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { readAgo } from "../../lib/ago";
import {
  chipCounts,
  EVERY_REGION,
  errorShare,
  FIRST_SORT,
  FUNCTION_CHIPS,
  functionCounts,
  lastCalled,
  listAddress,
  listPage,
  monthlyMoney,
  nextSorting,
  nextStep,
  parseRemembered,
  READING_WORDS,
  REMEMBER_MOST_CHARS,
  rememberedKey,
  runTime,
  type SortColumn,
  type Sorting,
  shortCount,
  shownFunctions,
  stepLines,
  tookWords,
  trendPeak,
} from "../../lib/functionList";
import { functionPage } from "../../lib/pages";
import { regionWords } from "../../lib/regions";
import { catalog } from "../../state";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import { RegionPicker, RegionTag } from "../RegionPicker";
import { useEscape } from "../useEscape";

const kept = new Map<string, Listing>();
const PERCENT = 100;
const SMALLEST_BAR = 4;
const TONE_WORDS: Record<string, string> = {
  bad: "failing",
  warn: "has a warning",
  ok: "healthy",
  idle: "not called",
  "": "not read yet",
};
const COLUMNS: { column: SortColumn; label: string; title: string }[] = [
  { column: "name", label: "Function", title: "Sort by name" },
  {
    column: "problems",
    label: "14 days",
    title: "Problems first: failing, then warned, then the most failed calls",
  },
  { column: "calls", label: "Calls", title: "Sort by calls" },
  { column: "errors", label: "Errors", title: "Sort by the share of calls that failed" },
  { column: "duration", label: "Avg run", title: "Sort by the average run time" },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost" },
  { column: "called", label: "Last called", title: "Sort by when it was last called" },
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
function useFunctionList(region: string, refreshed: number): Reading {
  const [reading, setReading] = useState<Reading>(() => ({
    listing: kept.get(region) ?? remembered(region),
    step: "list",
    error: "",
    isRemembered: !kept.has(region),
    took: {},
    startedAt: Date.now(),
  }));

  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      const inSession = refresh ? null : (kept.get(region) ?? null);
      let listing = inSession ?? remembered(region);
      let isRemembered = !inSession && listing !== null;
      let step: ListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<ListStep, number>> = {};
      let startedAt = Date.now();
      setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      while (step && isCurrent) {
        try {
          listing = await api<Listing>(listAddress(region, step, refresh && step === "list"));
        } catch (problem) {
          if (isCurrent) setReading({ listing, step, error: messageOf(problem), isRemembered, took, startedAt });
          return;
        }
        if (!isCurrent) return;
        took[step] = Date.now() - startedAt;
        startedAt = Date.now();
        isRemembered = false;
        kept.set(region, listing);
        step = nextStep(listing);
        if (!step) remember(region, listing);
        setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [region, refreshed]);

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
        location.hash = listPage(picked);
      }}
    />
  );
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
  if (state === "reading") return <span class="aa-spin" aria-hidden="true" />;
  return <span class="aa-fl-step-dot" aria-hidden="true" />;
}

/** The three steps the list is read in, each read, being read (with its seconds) or still to come. */
function Steps({ reading }: { reading: Reading }) {
  const { listing, step, error, took, startedAt } = reading;
  const done = reading.isRemembered ? [] : (listing?.steps ?? []);
  const elapsed = useSeconds(startedAt);
  return (
    <ol class="aa-fl-steps" aria-label="Reading the list">
      {stepLines(done, step, Boolean(error)).map((line) => {
        const spent = took[line.step];
        let time = "";
        if (spent !== undefined) time = tookWords(spent);
        else if (line.state === "reading") time = tookWords(elapsed);
        return (
          <li key={line.step} class={`aa-fl-step aa-fl-step-${line.state}`} title={READING_WORDS[line.step]}>
            <StepMark state={line.state} />
            <span>{line.label}</span>
            {time ? <span class="aa-fl-step-time">{time}</span> : null}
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
      <p class="aa-fl-line aa-bad" role="alert">
        {`Couldn't read ${step === "list" || !listing ? "the functions" : "all of it"}: ${error}`}
      </p>
    );
  }
  if (step) {
    const shown = listing ? count(listing.functions.length, "function") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress" role="status">
        <Steps reading={reading} />
        <span class="aa-fl-line">{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const attention = listing.functions.filter((fn) => fn.warnings > 0).length;
  const cost = listing.metrics_read
    ? ` · ${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (${readCost(listing.read_cost)})`
    : "";
  const said = attention
    ? ` · ${count(attention, "function")} need attention, listed first`
    : " · none needs attention";
  return (
    <p class="aa-fl-line">
      {`${count(listing.functions.length, "function")}${said}${cost} · read ${readAgo(listing.read_at)}`}
    </p>
  );
}

const SKELETON_ROWS = 8;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class="aa-fl-table aa-fl-skeleton" aria-hidden="true">
      <div class="aa-fl-head">
        <span />
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`aa-fl-col aa-fl-c-${column}`}>
            {label}
          </span>
        ))}
        <span class="aa-fl-col aa-fl-c-warn" />
      </div>
      <ul class="aa-fl-rows">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class="aa-fl-row" style={{ "--aa-row": row }}>
            <span class="aa-fl-dot" />
            <span class="aa-fl-who">
              <span class="aa-skel" style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span class="aa-skel aa-skel-thin" style={{ width: `${55 + ((row * 23) % 30)}%` }} />
            </span>
            <span class="aa-skel aa-fl-c-problems" />
            <span class="aa-skel aa-fl-c-calls" />
            <span class="aa-skel aa-fl-c-errors" />
            <span class="aa-skel aa-fl-c-duration" />
            <span class="aa-skel aa-fl-c-cost" />
            <span class="aa-skel aa-fl-c-called" />
            <span />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Notes({ listing }: { listing: Listing }) {
  if (!listing.notes.length) return null;
  return (
    <ul class="aa-fl-notes">
      {listing.notes.map((note) => (
        <li key={note.message} class={`aa-b-note aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </li>
      ))}
    </ul>
  );
}

interface ChipsProps {
  functions: ListedFunction[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndChips({ functions, chip, text, onChip, onText }: ChipsProps) {
  const counts = chipCounts(functions);
  return (
    <div class="aa-fl-search">
      <label class="aa-sr" for="aa-fl-find">
        Search the functions
      </label>
      <input
        id="aa-fl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Search: name, description, runtime, trigger…"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class="aa-fl-chips">
        <legend class="aa-sr">Keep only</legend>
        {FUNCTION_CHIPS.map((each) => (
          <button
            key={each.key}
            type="button"
            class={`aa-chip${each.key === chip ? " aa-on" : ""}${each.tone ? ` aa-chip-${each.tone}` : ""}`}
            aria-pressed={each.key === chip}
            disabled={each.key !== "all" && !counts[each.key]}
            onClick={() => onChip(each.key === chip ? "all" : each.key)}
          >
            {`${each.label} ${counts[each.key] ?? 0}`}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

function Trend({ fn }: { fn: ListedFunction }) {
  if (fn.calls === null) return <span class="aa-skel aa-fl-c-problems" />;
  if (!fn.trend.length) return <span class="aa-fl-trend aa-fl-c-problems aa-quiet">—</span>;
  const peak = trendPeak(fn.trend);
  return (
    <span class="aa-fl-trend aa-fl-c-problems" aria-hidden="true">
      {fn.trend.map(([calls, failed], day) => {
        const height = peak ? Math.max((calls / peak) * PERCENT, calls ? SMALLEST_BAR : 0) : 0;
        const failedShare = calls ? Math.min(failed / calls, 1) * PERCENT : 0;
        return (
          <span key={day} class="aa-fl-day" style={{ height: `${height}%` }}>
            <span class="aa-fl-day-bad" style={{ height: `${failedShare}%` }} />
          </span>
        );
      })}
    </span>
  );
}

interface HeaderProps {
  sorting: Sorting;
  onSort: (column: SortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  return (
    <div class="aa-fl-head">
      <span aria-hidden="true" />
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? " ↓" : " ↑") : "";
        return (
          <button
            key={column}
            type="button"
            class={`aa-fl-col aa-fl-c-${column}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow.trim()} ${label}` : label}
          </button>
        );
      })}
      <span class="aa-fl-col aa-fl-c-warn" title="Warnings">
        <Icon of={TriangleAlert} alone />
      </span>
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

interface RowProps {
  fn: ListedFunction;
  isMulti: boolean;
  days: number;
  isOpen: boolean;
  onOpen: () => void;
}

function Row({ fn, isMulti, days, isOpen, onOpen }: RowProps) {
  const about =
    fn.headline ||
    [fn.description, fn.triggers.join(", "), `${fn.memory_mb} MB`, `${fn.timeout_s} s`].filter(Boolean).join(" · ");
  const share = errorShare(fn);
  const tone = errorTone(fn);
  return (
    <li class={`aa-fl-row${isOpen ? " aa-on" : ""}`}>
      <button
        type="button"
        class="aa-fl-open"
        aria-expanded={isOpen}
        aria-label={`${fn.name}: ${TONE_WORDS[fn.tone] ?? fn.tone}`}
        onClick={onOpen}
      />
      <span class={`aa-fl-dot aa-tone-${fn.tone || "unread"}`} title={TONE_WORDS[fn.tone] ?? fn.tone} />
      <span class="aa-fl-who">
        <span class="aa-fl-name">
          <a href={functionPage(pageName(fn, isMulti))}>{fn.name}</a>
          <span class={`aa-fl-rt aa-tone-${fn.runtime_tone}`}>{fn.runtime_label}</span>
          {isMulti ? <RegionTag code={fn.region} codeOnly /> : null}
        </span>
        <span class={`aa-fl-about${fn.headline ? ` aa-fl-hl aa-tone-${fn.tone}` : ""}`}>{about}</span>
      </span>
      <Trend fn={fn} />
      {fn.calls === null ? (
        <>
          <span class="aa-skel aa-fl-c-calls" />
          <span class="aa-skel aa-fl-c-errors" />
          <span class="aa-skel aa-fl-c-duration" />
          <span class="aa-skel aa-fl-c-cost" />
          <span class="aa-skel aa-fl-c-called" />
        </>
      ) : (
        <>
          <span class="aa-fl-num aa-fl-c-calls">{shortCount(fn.calls)}</span>
          <span class="aa-fl-num aa-fl-c-errors">
            {tone ? <span class={`aa-pill aa-tone-${tone}`}>{share}</span> : share}
          </span>
          <span class="aa-fl-num aa-fl-c-duration">{runTime(fn.avg_ms)}</span>
          <span class="aa-fl-num aa-fl-c-cost">{monthlyMoney(fn.monthly_cost)}</span>
          <span class="aa-fl-num aa-fl-c-called">{lastCalled(fn, days)}</span>
        </>
      )}
      <span class="aa-fl-num aa-fl-c-warn">{fn.warnings ? <span class="aa-fl-warns">{fn.warnings}</span> : ""}</span>
    </li>
  );
}

interface PanelProps {
  fn: ListedFunction;
  isMulti: boolean;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function FunctionPanel({ fn, isMulti, place, total, onStep, onClose }: PanelProps) {
  useEscape(onClose);
  const name = pageName(fn, isMulti);
  const facts = [
    fn.runtime_label,
    `${fn.memory_mb.toLocaleString("en-US")} MB`,
    `${fn.timeout_s} s timeout`,
    fn.architecture,
    fn.package_type === "Image" ? "container image" : "",
    regionWords(fn.region),
  ].filter(Boolean);
  return (
    <aside class="aa-fl-panel" aria-label={`${fn.name} in short`}>
      <div class="aa-fl-panel-bar">
        <button
          type="button"
          class="aa-ghost"
          disabled={place <= 0}
          onClick={() => onStep(-1)}
          title="The one above"
          aria-label="The one above"
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <span class="aa-quiet">{`${place + 1} of ${total}`}</span>
        <button
          type="button"
          class="aa-ghost"
          disabled={place >= total - 1}
          onClick={() => onStep(1)}
          title="The one below"
          aria-label="The one below"
        >
          <Icon of={ChevronRight} alone />
        </button>
        <span class="aa-s3-gap" />
        <button type="button" class="aa-ghost" onClick={onClose} title="Close (Esc)" aria-label="Close">
          <Icon of={X} alone />
        </button>
      </div>
      <h2>{fn.name}</h2>
      <p class="aa-quiet">{facts.join(" · ")}</p>
      {fn.description ? <p>{fn.description}</p> : null}
      {fn.triggers.length ? <p class="aa-quiet">{`Called by ${fn.triggers.join(", ")}`}</p> : null}
      <div class="aa-fl-panel-links">
        <a class="aa-run" href={functionPage(name)}>
          Open its page
        </a>
        <a class="aa-ghost" href={functionPage(name, "errors")}>
          Errors
        </a>
        <a class="aa-ghost" href={functionPage(name, "logs")}>
          Logs
        </a>
      </div>
      <Findings
        block={{
          kind: "findings",
          items: fn.findings,
          empty: fn.calls === null ? "" : "Nothing to fix here, as far as the list reads.",
        }}
      />
    </aside>
  );
}

function emptyWords(listing: Listing, text: string, chip: string): string {
  if (!listing.functions.length) {
    const where = listing.region === EVERY_REGION ? "any region" : (listing.regions[0] ?? "this region");
    return `No Lambda functions in ${where}.`;
  }
  return text
    ? `No function matches '${text}'${chip === "all" ? "" : " with that chip"}.`
    : "None of the functions is like that.";
}

export function FunctionList({ service, args }: { service: Service; args: Record<string, string> }) {
  const region = args.region ?? "";
  const [refreshed, setRefreshed] = useState(0);
  const reading = useFunctionList(region, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);
  const [picked, setPicked] = useState("");
  const listing = reading.listing;
  const functions = listing?.functions ?? [];
  const shown = useMemo(() => shownFunctions(functions, { chip, text, sorting }), [functions, chip, text, sorting]);
  const place = shown.findIndex((fn) => fn.arn === picked);
  const open = shown[place];
  const isMulti = region === EVERY_REGION;
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;
  const bodyClass = `aa-fl-body${open ? " aa-with-panel" : ""}${isStale ? " aa-fl-stale" : ""}`;

  useEffect(() => setPicked(""), [region]);

  return (
    <div class="aa-fl">
      <div class="aa-head">
        <Crumbs service={service} group="Functions" />
        <h1>Functions</h1>
        <p class="aa-lede">
          Every function in the region, with its calls, errors, run time and cost a month, the ones that need attention
          first. A click shows what's wrong with one; its name opens its page.
        </p>
      </div>
      <div class="aa-fl-controls">
        <RegionPick region={region} listing={listing} />
        <button
          type="button"
          class={`aa-ghost aa-fl-again${isReading ? " aa-on" : ""}`}
          disabled={isReading}
          onClick={() => setRefreshed(refreshed + 1)}
        >
          <Icon of={RotateCw} />
          {isReading ? "Reading" : "Read again"}
        </button>
      </div>
      <StatusLine reading={reading} />
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          {listing.functions.length ? (
            <SearchAndChips functions={functions} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={bodyClass}>
            {shown.length ? (
              <div class="aa-fl-table">
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class="aa-fl-rows" aria-label="Functions">
                  {shown.map((fn) => (
                    <Row
                      key={fn.arn}
                      fn={fn}
                      isMulti={isMulti}
                      days={listing.days}
                      isOpen={fn.arn === picked}
                      onOpen={() => setPicked(fn.arn === picked ? "" : fn.arn)}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <p class="aa-fl-empty">{emptyWords(listing, text, chip)}</p>
            )}
            {open ? (
              <FunctionPanel
                fn={open}
                isMulti={isMulti}
                place={place}
                total={shown.length}
                onStep={(step) => setPicked(shown[place + step]?.arn ?? picked)}
                onClose={() => setPicked("")}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

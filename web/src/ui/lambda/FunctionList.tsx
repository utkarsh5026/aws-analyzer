/**
 * Lambda's function list (#/lambda_functions/list?region=...): every function in the region, or every region,
 * read in three steps so the list shows at once and fills in (the functions, then CloudWatch's numbers, then who may
 * call each), each step's answer the whole list as far as it's read. A line each, kept short: its name and runtime,
 * its status in a word or two, calls, errors, run time and cost a month. The views (all, worth a look, healthy), the
 * search and a click on a column header filter and sort in the page, without asking again. A click shows the function
 * at a glance beside the list (‹ › and Esc), from the list alone; its Analyze button reads the function's page (its
 * settings, triggers and numbers) only when asked, and lists what to fix. Its name opens its page.
 */

import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, RotateCw, ScanSearch, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { FunctionPage } from "../../api/function";
import type { ListedFunction, FunctionList as Listing, ListStep } from "../../api/functions";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import {
  analyzeAddress,
  chipCounts,
  EVERY_REGION,
  errorShare,
  FIRST_SORT,
  FUNCTION_CHIPS,
  functionCounts,
  functionStatus,
  glanceFacts,
  isWorthALook,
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
} from "../../lib/functionList";
import { functionPage, pageForAction } from "../../lib/pages";
import { catalog } from "../../state";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import { RegionPicker, RegionTag } from "../RegionPicker";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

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
  const worth = listing.functions.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (${readCost(listing.read_cost)})`
    : "";
  return (
    <p class="aa-fl-line" title={cost}>
      <span>{count(listing.functions.length, "function")}</span>
      {worth ? <span class="aa-fl-worth">{`${worth} worth a look`}</span> : <span>all healthy</span>}
      <span>{`read ${readAgo(listing.read_at)}`}</span>
    </p>
  );
}

const SKELETON_ROWS = 8;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class="aa-fl-table aa-fl-skeleton" aria-hidden="true">
      <div class="aa-fl-head">
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`aa-fl-col aa-fl-c-${column}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class="aa-fl-rows">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class="aa-fl-row" style={{ "--aa-row": row }}>
            <span class="aa-fl-who">
              <span class="aa-skel" style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span class="aa-skel aa-skel-thin" style={{ width: `${25 + ((row * 23) % 20)}%` }} />
            </span>
            <span class="aa-skel aa-fl-c-problems" />
            <span class="aa-skel aa-fl-c-calls" />
            <span class="aa-skel aa-fl-c-errors" />
            <span class="aa-skel aa-fl-c-duration" />
            <span class="aa-skel aa-fl-c-cost" />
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

interface ViewsProps {
  functions: ListedFunction[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ functions, chip, text, onChip, onText }: ViewsProps) {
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
        placeholder="Find a function: name, runtime, trigger…"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class="aa-seg aa-fl-views" aria-label="Show">
        {FUNCTION_CHIPS.map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === chip ? "aa-on" : ""}
            aria-pressed={each.key === chip}
            onClick={() => onChip(each.key)}
          >
            {each.label}
            <span class="aa-fl-view-count">{counts[each.key] ?? 0}</span>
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
    <div class="aa-fl-head">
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
    <span class={`aa-fl-status aa-tone-${status.tone || "unread"}`}>
      <span class="aa-fl-status-dot" aria-hidden="true" />
      {status.label}
    </span>
  );
}

interface RowProps {
  fn: ListedFunction;
  isMulti: boolean;
  isOpen: boolean;
  onOpen: () => void;
}

function Row({ fn, isMulti, isOpen, onOpen }: RowProps) {
  const share = errorShare(fn);
  const tone = errorTone(fn);
  return (
    <li class={`aa-fl-row${isOpen ? " aa-on" : ""}`}>
      <button
        type="button"
        class="aa-fl-open"
        aria-expanded={isOpen}
        aria-label={`${fn.name}: ${functionStatus(fn).label}`}
        onClick={onOpen}
      />
      <span class="aa-fl-who">
        <span class="aa-fl-name">
          <a href={functionPage(pageName(fn, isMulti))}>{fn.name}</a>
          {isMulti ? <RegionTag code={fn.region} codeOnly /> : null}
        </span>
        <span class={`aa-fl-rt aa-tone-${fn.runtime_tone}`}>{fn.runtime_label}</span>
      </span>
      <span class="aa-fl-c-problems">
        <StatusPill fn={fn} />
      </span>
      {fn.calls === null ? (
        <>
          <span class="aa-skel aa-fl-c-calls" />
          <span class="aa-skel aa-fl-c-errors" />
          <span class="aa-skel aa-fl-c-duration" />
          <span class="aa-skel aa-fl-c-cost" />
        </>
      ) : (
        <>
          <span class="aa-fl-num aa-fl-c-calls">{shortCount(fn.calls)}</span>
          <span class={`aa-fl-num aa-fl-c-errors${tone ? ` aa-tone-${tone}` : ""}`}>{share}</span>
          <span class="aa-fl-num aa-fl-c-duration">{runTime(fn.avg_ms)}</span>
          <span class="aa-fl-num aa-fl-c-cost">{monthlyMoney(fn.monthly_cost)}</span>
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
  const [isAsked, setAsked] = useState(false);
  const read = useRead<FunctionPage>(isAsked ? analyzeAddress(name) : null);
  if (!isAsked) {
    return (
      <div class="aa-fl-analyze">
        <button type="button" class="aa-fl-analyze-go" onClick={() => setAsked(true)}>
          <Icon of={ScanSearch} />
          Analyze
        </button>
        <a class="aa-ghost" href={functionPage(name, "logs")}>
          Logs
        </a>
        <a class="aa-ghost" href={functionPage(name, "code")}>
          Code
        </a>
        <p class="aa-fl-hint">Reads its settings, triggers and 30 days of numbers, then says what's worth fixing.</p>
      </div>
    );
  }
  if (read.reading || (!read.data && !read.error)) {
    return (
      <div class="aa-fl-analyzing" role="status">
        <span class="aa-fl-bar" aria-hidden="true" />
        <span>Reading its settings, triggers and numbers…</span>
      </div>
    );
  }
  if (read.error || !read.data) {
    return (
      <div class="aa-fl-analyzing">
        <p class="aa-fl-line aa-bad" role="alert">{`Couldn't analyze it: ${read.error}`}</p>
        <button type="button" class="aa-ghost" onClick={read.readAgain}>
          Try again
        </button>
      </div>
    );
  }
  const findings = read.data.findings;
  return (
    <section class="aa-fl-fixes" aria-label="What to fix">
      <div class="aa-fl-fixes-head">
        <h3>{findings.length ? `${count(findings.length, "thing")} worth fixing` : "Nothing to fix"}</h3>
        <button type="button" class="aa-link-button" onClick={read.readAgain}>
          Check again
        </button>
      </div>
      {findings.length ? (
        <ul>
          {findings.map((finding) => (
            <li key={finding.message}>
              <a href={findingTarget(name, finding)}>
                <span class={`aa-fl-status-dot aa-tone-${findingTone(finding.level)}`} aria-hidden="true" />
                <span class="aa-fl-fix-text">
                  <Prose parts={finding.headline} />
                </span>
                <Icon of={ChevronRight} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class="aa-fl-clear">
          <Icon of={Check} />
          Its settings and numbers show nothing worth fixing.
        </p>
      )}
      <a class="aa-fl-deeper" href={functionPage(name)}>
        See the full analysis
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

interface PanelProps {
  fn: ListedFunction;
  isMulti: boolean;
  days: number;
  hasCallers: boolean;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function FunctionPanel({ fn, isMulti, days, hasCallers, place, total, onStep, onClose }: PanelProps) {
  useEscape(onClose);
  const name = pageName(fn, isMulti);
  const summary = fn.headline || fn.description;
  let callers: ComponentChildren = <span class="aa-quiet">Reading…</span>;
  if (hasCallers && fn.triggers.length) {
    callers = fn.triggers.map((trigger) => (
      <span key={trigger} class="aa-fl-caller">
        {trigger}
      </span>
    ));
  } else if (hasCallers) {
    callers = <span class="aa-quiet">Nothing found: it's called directly</span>;
  }
  return (
    <aside class="aa-fl-panel" aria-label={`${fn.name} at a glance`}>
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
      <div class="aa-fl-panel-title">
        <h2>
          <a href={functionPage(name)}>{fn.name}</a>
        </h2>
        <StatusPill fn={fn} />
      </div>
      <p class="aa-fl-summary">
        {summary || `${fn.runtime_label} · ${fn.architecture}${isMulti ? ` · ${fn.region}` : ""}`}
      </p>
      <dl class="aa-fl-facts">
        {glanceFacts(fn, days).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <p class="aa-fl-callers">
        <span class="aa-fl-callers-label">Called by</span>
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
  if (text) return `No function matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  return chip === "healthy" ? "None of them is healthy yet." : "Nothing is worth a look: every function is healthy.";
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
      <div class="aa-fl-top">
        <div class="aa-head">
          <Crumbs service={service} group="Functions" />
          <h1>Functions</h1>
          <StatusLine reading={reading} />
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
      </div>
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          {listing.functions.length ? (
            <SearchAndViews functions={functions} chip={chip} text={text} onChip={setChip} onText={setText} />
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
                days={listing.days}
                hasCallers={listing.steps.includes("extras")}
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

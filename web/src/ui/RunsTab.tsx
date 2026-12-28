/**
 * The Logs tab of a function's page: its runs, a line each (when, how it ended, run time, memory, cold start, what
 * failed), read from GET /api/lambda_functions/runs for the window picked, or the runs a search or a request ID finds,
 * each whole. Chips keep the failed, timed out or cold ones without reading again. A click opens the run in place
 * under its row, the list's full width (its numbers and lambda/RunLog: a failed run on the lines around its problem);
 * several can be open at once, and Fold closes them all.
 * The search box takes words, or a query of the runs' fields (duration > 15s and cold, rows > 1000), which the server
 * reads as runs() does; Fields lists the ones the runs have, Sort orders them by any of them and Group by sums them up
 * per value of one (lambda/RunsQuery), a group's click keeping its runs in the list.
 * Ask in words has the agent's model write the search from plain English (lambda/AskLogs), which can hold words and a
 * condition together (search= and where=). A read that stops at its limit asks whether to raise it (lines=).
 * The address holds the window, the search, the sort and the grouping (and a request ID, which opens that run), so a
 * run can be linked to.
 * Live follows the function's new lines as the explorer's Live tab does (GET /api/live/lambda_functions/lines, every
 * few seconds, at most the stream's minutes): the runs they belong to join the list, the new ones marked, while the
 * tab is open, the window runs up to now and no search narrows it. Pause holds the list still while new runs are
 * collected; stopping Live keeps the runs it brought, and following again goes on from its last read.
 */

import { ChevronRight, FileText, Radio, RotateCw, Square } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../api/client";
import { followLive } from "../api/events";
import type { LinesSample, LiveStart, NoteEvent, RunField, RunInfo, RunningNow, RunsPage } from "../api/types";
import { CopyButton } from "../blocks/actions";
import { leftOutWords, resumeAddress } from "../lib/following";
import { agoText } from "../lib/live";
import { readsAsRequest } from "../lib/logAsk";
import { askable, runsSays } from "../lib/onScreen";
import { functionPage, LOGS_TAB } from "../lib/pages";
import { runPage } from "../lib/runPage";
import {
  chipCounts,
  chipOf,
  groupRuns,
  liveAddress,
  memoryUsed,
  mergeRuns,
  queryNote,
  RUN_CHIPS,
  runGroupings,
  runOrders,
  runSummary,
  runsAddress,
  runTime,
  withField,
} from "../lib/runs";
import { dayWords, describeWindow, readArgs, type TimeWindow, windowArgs, windowFromArgs } from "../lib/timeWindow";
import { useSays } from "./agent/onScreen";
import { Icon } from "./Icon";
import { AskButton, AskProblem, askedFor, LeftOut, type LogAsker, ReadAs, useAskLogs } from "./lambda/AskLogs";
import { RunLog } from "./lambda/RunLog";
import { FieldsList, GroupTable, RunsMenu } from "./lambda/RunsQuery";
import { CHIP, GHOST, PILL, QUIET, SR, STATUS } from "./look";
import { Nothing, SmallTrouble, Trouble } from "./nim/Said";
import { PauseButton, type Paused, usePaused } from "./Pause";
import { Waiting } from "./scenes/Scene";
import { TimePicker } from "./TimePicker";

const RUNS_LIVE = [
  "aa-runs-live tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_10px] tw:m-0 tw:text-muted",
  "tw:text-[.85rem] tw:[&_.aa-bad]:text-bad",
].join(" ");
const LIVE_DOT = [
  "aa-live-dot tw:w-2 tw:h-2 tw:rounded-[50%] tw:bg-line-2 tw:[&.aa-on]:bg-ok",
  "tw:[&.aa-on]:[animation:aa-pulse_2s_ease-in-out_infinite]",
  "tw:motion-reduce:[&:is(html_*).aa-on]:[animation:none]",
].join(" ");
const RUNS_SEARCH = [
  "aa-runs-search tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:[flex:1_1_320px] tw:min-w-0",
].join(" ");
const RUN_FACTS = [
  "aa-run-facts tw:flex tw:flex-wrap tw:gap-[4px_18px] tw:m-0 tw:text-[.82rem] tw:[&_div]:flex",
  "tw:[&_div]:gap-1.5 tw:[&_dt]:text-muted tw:[&_dd]:m-0",
].join(" ");
const RUN_OPEN = [
  "aa-run-open tw:flex tw:flex-col tw:gap-2.5 tw:pt-1 tw:pr-3.5 tw:pb-3.5 tw:pl-9",
  "tw:[scroll-margin-top:120px] tw:[@media(max-width:700px)]:pl-3",
].join(" ");
const RUN_ERROR = ["aa-run-error tw:m-0 tw:text-bad", "tw:text-[.86rem]"].join(" ");
const RUN_ROW = [
  "aa-run-row tw:[&.aa-run-new]:[background:color-mix(in_srgb,var(--ok)_9%,var(--surface))] tw:grid",
  "tw:grid-cols-[1em_7.2em_7.5em_5.2em_9.5em_3em_minmax(0,1fr)] tw:gap-2.5 tw:items-center tw:w-full",
  "tw:py-[7px] tw:px-3 tw:border-0 tw:[background:none] tw:text-[.82rem] tw:text-left tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[@media(max-width:700px)]:grid-cols-[1em_6em_7em_minmax(0,1fr)]",
].join(" ");
const RUN_ITEM = "aa-run-item tw:[&.aa-open]:bg-paper";
const RUN_COLD = "aa-run-cold tw:text-accent-deep tw:text-[.75rem] tw:[@media(max-width:700px)]:[.aa-run-row_&]:hidden";
const RUNS = [
  "aa-runs tw:[.aa-pagetabs_+_&]:mt-4.5 tw:flex tw:flex-col tw:gap-3",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:font-mono",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[&_button]:[font:inherit] tw:[&_button]:text-inherit tw:[&_select]:[font:inherit]",
  "tw:[&_select]:text-inherit tw:[&_input]:[font:inherit] tw:[&_input]:text-inherit",
  "tw:[&_:is(button,select,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,select,input):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(button,select,input):focus-visible]:rounded-md",
].join(" ");
const RUN_LIST = [
  "aa-run-list tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:[&_>_li_+_li]:border-t tw:[&_>_li_+_li]:border-t-line",
].join(" ");

const kept = new Map<string, RunsPage>();
const DEFAULT_WINDOW = "1h";
const STATUS_WORDS: Record<string, string> = {
  ok: "ok",
  failed: "failed",
  timeout: "timed out",
  logged: "logged an error",
  running: "running",
};
const STATUS_TONES: Record<string, string> = { failed: "bad", timeout: "bad", logged: "warn", ok: "ok", running: "" };

export function clock(iso: string, withMs = false): string {
  const when = new Date(iso);
  const time = when.toLocaleTimeString("en-GB", { hour12: false });
  const ms = withMs ? `.${String(when.getMilliseconds()).padStart(3, "0")}` : "";
  const isToday = when.toDateString() === new Date().toDateString();
  return isToday
    ? `${time}${ms}`
    : `${when.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}${ms}`;
}

export function StatusPill({ run }: { run: RunInfo }) {
  return (
    <span class={`${PILL} aa-tone-${STATUS_TONES[run.status] ?? ""}`}>{STATUS_WORDS[run.status] ?? run.status}</span>
  );
}

/** The runs read for an address, kept for the session; `again` reads afresh. */
function useRunsPage(address: string) {
  const [page, setPage] = useState<RunsPage | null>(kept.get(address) ?? null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (again: boolean) => {
    if (!again && kept.has(address)) {
      setPage(kept.get(address) ?? null);
      return;
    }
    setReading(true);
    setError("");
    try {
      const answer = await api<RunsPage>(address);
      kept.set(address, answer);
      setPage(answer);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    read(false);
  }, [address]);

  return { page, error, reading, readAgain: () => read(true) };
}

const TICK_MS = 1000;
const NO_LIVE_WITH_SEARCH = "Live follows every new line: clear the search to follow it.";
const NO_LIVE_IN_THE_PAST = "Live follows new lines: pick a window that runs up to now (the last hour, the last day…).";
const NO_LIVE_SORTED = "Live adds new runs at the top: go back to newest first, without grouping, to follow it.";
const SEARCH_HINT = "Words, a query, or say what you want";

interface LiveRuns {
  start: LiveStart | null;
  runs: RunInfo[];
  running: RunningNow[];
  note: string;
  ended: string;
  readAt: number;
  /** Runs with new lines that weren't sent, because there were too many at once. */
  cut: number;
  /** Whether lines came faster than they could be read. */
  skipped: boolean;
}

const NOT_FOLLOWING: LiveRuns = {
  start: null,
  runs: [],
  running: [],
  note: "",
  ended: "",
  readAt: 0,
  cut: 0,
  skipped: false,
};

/**
 * The function's live lines while `round` isn't 0, as runs merged as they come. They stay when it stops; a new round,
 * or a connection that dropped, goes on from the last read (the first one from when `page` was read), as far back as
 * a run going then may have started.
 */
function useLiveRuns(name: string, round: number, page: RunsPage | null): LiveRuns {
  const [live, setLive] = useState<LiveRuns>(NOT_FOLLOWING);
  const lastRead = useRef({ at: "", timeout: 0 });
  const listed = useRef(page);
  listed.current = page;
  useEffect(() => {
    lastRead.current = { at: "", timeout: 0 };
    setLive(NOT_FOLLOWING);
  }, [name]);
  useEffect(() => {
    if (!round) return;
    setLive((now) => ({ ...now, note: "", ended: "" }));
    const stream = followLive(
      () => {
        const { at, timeout } = lastRead.current;
        return resumeAddress(
          liveAddress(name),
          at || (listed.current?.until ?? ""),
          at ? timeout : listed.current?.timeout_s,
        );
      },
      {
        start: (data) => setLive((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => {
          const sample = data as LinesSample;
          lastRead.current = { at: sample.read_at, timeout: sample.timeout };
          setLive((now) => ({
            ...now,
            runs: mergeRuns(now.runs, sample.runs),
            running: sample.running,
            note: "",
            readAt: Date.now(),
            cut: now.cut + sample.runs_cut,
            skipped: now.skipped || sample.skipped,
          }));
        },
        note: (data) => setLive((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setLive((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setLive((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream.close();
  }, [name, round]);
  return live;
}

function useNow(isTicking: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isTicking) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isTicking]);
  return now;
}

function liveWords(live: LiveRuns, now: number): string {
  if (!live.readAt) return "Reading its newest lines…";
  const every = live.start ? `new lines every ${live.start.every} s` : "new lines every few seconds";
  const going = live.running.length;
  const running = going ? `, ${going} ${going === 1 ? "run" : "runs"} going now` : "";
  return `Following ${every}, read ${agoText((now - live.readAt) / 1000)}${running}.`;
}

interface LiveLineProps {
  live: LiveRuns;
  paused: Paused<RunInfo>;
  onGoOn: () => void;
}

/** What Live is doing: when it last read and what's running, a read that failed, or why it stopped. */
function LiveLine({ live, paused, onGoOn }: LiveLineProps) {
  const isFollowing = !live.ended;
  const now = useNow(isFollowing);
  return (
    <p class={RUNS_LIVE} role="status">
      <span class={`${LIVE_DOT}${isFollowing ? " aa-on" : ""}`} aria-hidden="true" />
      <span>{live.ended || liveWords(live, now)}</span>
      {live.cut || live.skipped ? <span>{leftOutWords(live.cut, live.skipped, "run")}</span> : null}
      {live.note ? <span class="aa-bad">{live.note}</span> : null}
      <PauseButton paused={paused} noun="run" isError={(run) => Boolean(run.error)} />
      {live.ended ? (
        <button type="button" class={GHOST} onClick={onGoOn}>
          Go on following
        </button>
      ) : null}
    </p>
  );
}

/**
 * Where the tab goes: the window, the search, the condition beside its words, the sort, the grouping and how many log
 * lines to go through ('' for the usual), each as the address holds it.
 */
interface Asked {
  window: TimeWindow;
  search: string;
  where: string;
  lines: string;
  sort: string;
  group: string;
}

function askedRoute(name: string, asked: Asked): string {
  return functionPage(name, LOGS_TAB, {
    ...windowArgs(asked.window),
    search: asked.search.trim(),
    where: asked.where,
    lines: asked.lines,
    sort: asked.sort,
    group: asked.group,
  });
}

interface ControlsProps {
  name: string;
  asked: Asked;
  fields: RunField[];
  reading: boolean;
  onReadAgain: () => void;
  isLive: boolean;
  liveWhy: string;
  onLive: () => void;
  asker: LogAsker;
}

interface LiveButtonProps {
  isLive: boolean;
  why: string;
  onLive: () => void;
}

/** Live, or why it can't follow here ('' when it can). */
function LiveButton({ isLive, why, onLive }: LiveButtonProps) {
  return (
    <button
      class={`${GHOST} aa-runs-live-button tw:[&:is(html_*).aa-on]:border-ok tw:[&:is(html_*).aa-on]:text-ok ${isLive ? " aa-on" : ""}`}
      type="button"
      aria-pressed={isLive}
      disabled={Boolean(why)}
      title={why || "Follow its new lines as they arrive"}
      onClick={onLive}
    >
      <Icon of={isLive ? Square : Radio} />
      {isLive ? "Stop live" : "Live"}
    </button>
  );
}

function Controls({ name, asked, fields, reading, onReadAgain, isLive, liveWhy, onLive, asker }: ControlsProps) {
  const [typed, setTyped] = useState(asked.search);
  const box = useRef<HTMLInputElement>(null);
  const go = (picked: TimeWindow, words: string) => {
    location.hash = askedRoute(name, { ...asked, window: picked, search: words, lines: "" });
  };
  return (
    <form
      class="aa-runs-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        go(asked.window, typed);
      }}
    >
      <TimePicker id="aa-runs-time" value={asked.window} onPick={(picked) => go(picked, asked.search)} allowDays />
      <input
        ref={box}
        type="search"
        class={RUNS_SEARCH}
        aria-label="Search the lines, or ask the runs' fields"
        placeholder={SEARCH_HINT}
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      <button class={GHOST} type="submit">
        Search
      </button>
      <AskButton typed={typed} asker={asker} onEmpty={() => box.current?.focus()} />
      {fields.length ? (
        <FieldsList
          fields={fields}
          onPick={(field) => {
            setTyped(withField(typed, field));
            box.current?.focus();
          }}
        />
      ) : null}
      <button class={GHOST} type="button" onClick={onReadAgain} disabled={reading}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
      <LiveButton isLive={isLive} why={liveWhy} onLive={onLive} />
    </form>
  );
}

function Chips({ runs, picked, onPick }: { runs: RunInfo[]; picked: string; onPick: (key: string) => void }) {
  const counts = chipCounts(runs);
  return (
    <fieldset class="aa-runs-chips tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
      <legend class={SR}>Keep only</legend>
      {RUN_CHIPS.map((chip) => (
        <button
          key={chip.key}
          type="button"
          class={`${CHIP}${chip.key === picked ? " aa-on" : ""}`}
          aria-pressed={chip.key === picked}
          disabled={chip.key !== "all" && !counts[chip.key]}
          onClick={() => onPick(chip.key)}
        >
          {`${chip.label} ${counts[chip.key] ?? 0}`}
        </button>
      ))}
    </fieldset>
  );
}

interface RunRowProps {
  run: RunInfo;
  isOpen: boolean;
  isNew: boolean;
  /** It's the run the address asks for, scrolled to when it opens. */
  isAsked: boolean;
  /** The run's own page. */
  pageAddress: string;
  onToggle: () => void;
}

function RunFacts({ run }: { run: RunInfo }) {
  return (
    <dl class={RUN_FACTS}>
      <div>
        <dt>Started</dt>
        <dd>{clock(run.start, true)}</dd>
      </div>
      <div>
        <dt>Ran for</dt>
        <dd>{`${runTime(run.duration_ms)}${run.billed_ms !== null ? ` (billed ${runTime(run.billed_ms)})` : ""}`}</dd>
      </div>
      <div>
        <dt>Memory</dt>
        <dd>{memoryUsed(run) || "—"}</dd>
      </div>
      <div>
        <dt>Start</dt>
        <dd>{run.cold ? `cold${run.init_ms !== null ? `, ${runTime(run.init_ms)} to start` : ""}` : "warm"}</dd>
      </div>
      {run.version ? (
        <div>
          <dt>Version</dt>
          <dd>{run.version}</dd>
        </div>
      ) : null}
      <div class="aa-run-id tw:[&_code]:text-[.78rem]">
        <dt>Request ID</dt>
        <dd>
          <code>{run.request_id}</code> <CopyButton text={run.request_id} label="Copy ID" />
        </dd>
      </div>
    </dl>
  );
}

/** A run opened in place under its row, the list's full width: its numbers, what made it fail, and its log. */
function RunDetails({ run, isAsked, pageAddress }: { run: RunInfo; isAsked: boolean; pageAddress: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isAsked) box.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [isAsked]);
  return (
    <section ref={box} class={RUN_OPEN} aria-label={`Run ${run.request_id}`}>
      <RunFacts run={run} />
      {run.error ? <p class={RUN_ERROR}>{run.error.summary}</p> : null}
      <a class={`${GHOST} aa-run-page-link tw:self-start`} href={pageAddress}>
        <Icon of={FileText} />
        Open this run's page: its code, what called it, and how it differs
      </a>
      <RunLog key={run.key} run={run} />
    </section>
  );
}

/** The fields the query, sort or grouping names, before what the run said: 'rows 889 · query.region EMEA'. */
function RunValues({ run }: { run: RunInfo }) {
  const pairs = Object.entries(run.values ?? {}).filter(([, value]) => value);
  if (!pairs.length) return null;
  return (
    <span class="aa-run-values tw:inline-flex tw:gap-1.5 tw:mr-2">
      {pairs.map(([name, value]) => (
        <span key={name} class="tw:py-px tw:px-1.5 tw:rounded tw:bg-accent-soft tw:text-accent-deep tw:text-[.76rem]">
          <span class="tw:opacity-70">{name}</span> {value}
        </span>
      ))}
    </span>
  );
}

function RunRow({ run, isOpen, isNew, isAsked, pageAddress, onToggle }: RunRowProps) {
  const classes = `${RUN_ROW}${isOpen ? " aa-on" : ""}${isNew ? " aa-run-new" : ""}`;
  return (
    <li
      {...askable("run", run.request_id, { key: "request_id", text: `run at ${clock(run.start)}` })}
      class={isOpen ? `${RUN_ITEM} aa-open` : RUN_ITEM}
    >
      <button type="button" class={classes} aria-expanded={isOpen} onClick={onToggle}>
        <Icon of={ChevronRight} />
        <span class="aa-run-when tw:text-muted">{clock(run.start)}</span>
        <StatusPill run={run} />
        <span class="aa-run-time tw:text-right">{runTime(run.duration_ms)}</span>
        <span class="aa-run-memory tw:text-muted tw:[@media(max-width:700px)]:[.aa-run-row_&]:hidden">
          {memoryUsed(run)}
        </span>
        <span class={RUN_COLD}>{run.cold ? "cold" : ""}</span>
        <span class="aa-run-summary tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          <RunValues run={run} />
          {runSummary(run)}
        </span>
      </button>
      {isOpen ? <RunDetails run={run} isAsked={isAsked} pageAddress={pageAddress} /> : null}
    </li>
  );
}

const STILL_NOW_MS = 120_000;

/** When the runs were read from: 'since 14:20', 'since 3 Nov 00:00:00 to 10 Nov 00:00:00', or 'on Nov 9, Nov 27'. */
function readWhen(page: RunsPage): string {
  if (page.days?.length) return `on ${page.days.map((day) => dayWords(day, new Date())).join(", ")}`;
  const endsEarlier = Date.now() - Date.parse(page.until) > STILL_NOW_MS;
  return `since ${clock(page.since)}${endsEarlier ? ` to ${clock(page.until)}` : ""}`;
}

/** Where a search with no runs looked: back to where the read stopped, when its limit ended it early. */
function lookedWhen(page: RunsPage): string {
  if (!page.truncated || !page.covered_from) return readWhen(page);
  return `in the lines read, which go back to ${clock(page.covered_from)}`;
}

function readNote(page: RunsPage, count: number, shown: number, isKept: boolean): string {
  const words = page.search ? ` holding ${page.search}` : "";
  const isPart = page.matched !== undefined && page.matched > page.runs.length;
  const first = isPart ? `The first ${count} of ${page.matched?.toLocaleString("en-US")}` : count;
  const base = `${first} ${count === 1 ? "run" : "runs"}${words} ${readWhen(page)}`;
  const kept = shown === count ? "" : `, ${shown} shown`;
  if (page.truncated && page.covered_from && isKept)
    return `${base}${kept}. The read stopped at its limit: lines back to ${clock(page.covered_from)}.`;
  return `${base}${kept}.`;
}

/** Whether the function has no log group: Lambda makes it on the first run, so there's nothing that failed to be read. */
function hasNoLogGroup(page: RunsPage): boolean {
  return page.errors.logs === "ResourceNotFoundException";
}

function EmptyNote({ page, asker }: { page: RunsPage; asker: LogAsker }) {
  if (hasNoLogGroup(page))
    return (
      <Nothing>
        <p class={QUIET}>
          No logs yet: this function has no log group. Lambda makes one on the first run, as long as the function's role
          may write logs.
        </p>
      </Nothing>
    );
  const latest = page.latest ? ` Its newest line was at ${clock(page.latest)}: pick a longer time above.` : "";
  const condition = page.query?.text ? `matching ${page.query.text}` : "";
  const what = [page.search ? `holding ${page.search}` : "", condition].filter(Boolean).join(" and ");
  return (
    <Nothing mood={what ? "puzzled" : "empty"}>
      <p class={QUIET}>{`No runs ${what} ${lookedWhen(page)}.${latest}`}</p>
      {readsAsRequest(page.search) ? (
        <button type="button" class={GHOST} disabled={asker.isAsking} onClick={() => asker.ask(page.search)}>
          Those exact words are in no line: ask for it in words instead
        </button>
      ) : null}
    </Nothing>
  );
}

/**
 * Why Live can't follow here ('' when it can): a search narrows the runs, the window ends before now, or the runs are
 * sorted or grouped, where new ones wouldn't go at the top.
 */
function liveBlocked(asked: Asked, request: string): string {
  if (request || asked.search || asked.where) return NO_LIVE_WITH_SEARCH;
  if (asked.window.kind !== "recent") return NO_LIVE_IN_THE_PAST;
  if (asked.sort || asked.group) return NO_LIVE_SORTED;
  return "";
}

interface ArrangeProps {
  name: string;
  asked: Asked;
  fields: RunField[];
}

/** Sort and Group by, each a new read of the same window and search. */
function Arrange({ name, asked, fields }: ArrangeProps) {
  return (
    <div class="aa-runs-arrange tw:flex tw:flex-wrap tw:gap-3 tw:ml-auto">
      <RunsMenu
        label="Sort"
        choices={runOrders(fields, asked.sort).map((order) => ({ label: order.label, value: order.sort }))}
        value={asked.sort}
        onPick={(sort) => {
          location.hash = askedRoute(name, { ...asked, sort });
        }}
      />
      <RunsMenu
        label="Group by"
        choices={runGroupings(fields, asked.group).map((grouping) => ({
          label: grouping.label,
          value: grouping.field,
        }))}
        value={asked.group}
        onPick={(group) => {
          location.hash = askedRoute(name, { ...asked, group });
        }}
      />
    </div>
  );
}

function toggled(keys: Set<string>, key: string): Set<string> {
  const next = new Set(keys);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** The Logs tab: its controls, then the runs read, each opening in place under its row. */
export function RunsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const now = new Date();
  const window = windowFromArgs(args, now, DEFAULT_WINDOW);
  const request = args.request ?? "";
  const asked: Asked = {
    window,
    search: args.search ?? "",
    where: args.where ?? "",
    lines: args.lines ?? "",
    sort: args.sort ?? "",
    group: args.group ?? "",
  };
  const asksTime = Boolean(args.since || args.days);
  const time = request && !asksTime ? {} : readArgs(window, now);
  const address = runsAddress(name, { ...asked, time, request });
  const { page, error, reading, readAgain } = useRunsPage(address);
  const asker = useAskLogs(name, page, describeWindow(window, now).label, (found) => {
    const picked = found.since
      ? windowFromArgs({ since: found.since, until: found.until }, now, DEFAULT_WINDOW)
      : window;
    return askedRoute(name, { ...found, window: picked, lines: "" });
  });
  const go = (changed: Partial<Asked>) => {
    location.hash = askedRoute(name, { ...asked, ...changed });
  };
  const [keptAt, setKeptAt] = useState("");
  const [chip, setChip] = useState("all");
  const [pickedGroup, setPickedGroup] = useState("");
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const liveWhy = liveBlocked(asked, request);
  const [liveRound, setLiveRound] = useState(0);
  const live = useLiveRuns(name, liveWhy ? 0 : liveRound, page);
  const isLive = !liveWhy && liveRound > 0;

  useEffect(() => {
    const askedRun = page?.runs.find((run) => run.request_id === request);
    if (askedRun) setOpenKeys((keys) => new Set([...keys, askedRun.key]));
  }, [page, request]);
  useEffect(() => setPickedGroup(""), [address]);

  const read = page?.runs ?? [];
  const latest = useMemo(() => (liveWhy ? read : mergeRuns(read, live.runs)), [page, live.runs, liveWhy]);
  const paused = usePaused(latest, (run) => run.key, isLive, address);
  const runs = paused.shown;
  useSays(page ? runsSays(runs) : null);
  const readKeys = new Set(read.map((run) => run.key));
  const groups = page?.groups ?? [];
  const fields = page?.fields ?? [];
  const shown = groupRuns(runs, groups, pickedGroup).filter(chipOf(chip).keeps);
  const note = page ? queryNote(page) : "";
  const openCount = shown.filter((run) => openKeys.has(run.key)).length;
  return (
    <section class={RUNS} aria-label="Runs">
      <Controls
        key={address}
        name={name}
        asked={{ ...asked, search: request || asked.search }}
        fields={fields}
        reading={reading}
        onReadAgain={readAgain}
        isLive={isLive}
        liveWhy={liveWhy}
        onLive={() => setLiveRound(isLive ? 0 : liveRound + 1)}
        asker={asker}
      />
      <AskProblem problem={asker.problem} />
      {request ? null : (
        <ReadAs
          asked={askedFor(name, askedRoute(name, { ...asked, lines: "" }))}
          search={asked.search}
          where={asked.where}
          onChange={(search, where) => go({ search, where, lines: "" })}
        />
      )}
      {isLive ? <LiveLine live={live} paused={paused} onGoOn={() => setLiveRound(liveRound + 1)} /> : null}
      {error ? <Trouble>{`Couldn't read the runs: ${error}`}</Trouble> : null}
      {!page && reading ? <Waiting service="lambda_functions">Reading its log lines…</Waiting> : null}
      {page ? (
        <>
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
            <Chips runs={runs} picked={chip} onPick={setChip} />
            <Arrange name={name} asked={asked} fields={fields} />
          </div>
          {note ? (
            <p
              class={`${QUIET} aa-runs-query tw:m-0 ${page.query?.problem || page.query?.unknown.length ? "tw:text-warn!" : ""}`}
            >
              {note}
            </p>
          ) : null}
          {groups.length ? (
            <GroupTable by={page.group_by ?? ""} groups={groups} picked={pickedGroup} onPick={setPickedGroup} />
          ) : null}
          {Object.entries(hasNoLogGroup(page) ? {} : page.errors).map(([part, code]) => (
            <SmallTrouble key={part} class={STATUS}>{`Couldn't read its ${part}: ${code}.`}</SmallTrouble>
          ))}
          <LeftOut
            more={keptAt === address ? null : page.more}
            kept={page.kept}
            when={(iso) => clock(iso)}
            onRaise={(lines) => go({ lines: String(lines) })}
            onKeep={() => setKeptAt(address)}
          />
          {runs.length ? (
            <p class={`${QUIET} aa-runs-note tw:m-0`}>
              {readNote(page, runs.length, shown.length, keptAt === address)}
            </p>
          ) : (
            <EmptyNote page={page} asker={asker} />
          )}
          {openCount ? (
            <button
              type="button"
              class={`${GHOST} aa-runs-fold tw:[align-self:flex-start]`}
              onClick={() => setOpenKeys(new Set())}
            >
              {`Fold ${openCount === 1 ? "the open run" : `all ${openCount} open runs`}`}
            </button>
          ) : null}
          <ol class={RUN_LIST} hidden={!shown.length}>
            {shown.map((run) => (
              <RunRow
                key={run.key}
                run={run}
                isOpen={openKeys.has(run.key)}
                isNew={!readKeys.has(run.key)}
                isAsked={run.request_id === request}
                pageAddress={runPage(name, run.request_id, run.start)}
                onToggle={() => setOpenKeys(toggled(openKeys, run.key))}
              />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

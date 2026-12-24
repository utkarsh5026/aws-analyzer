/**
 * A function's runs as lines that open in place: when each began, how it ended, its run time, memory and cold start,
 * and what it said; opened, its numbers, what made it fail and its log. The Logs tab lists the runs it read this way,
 * and Live the ones that come.
 */

import { ChevronRight, FileText } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { RunInfo } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { memoryUsed, runSummary, runTime } from "../../lib/runs";
import { Icon } from "../Icon";
import { GHOST, PILL } from "../look";
import { RunLog } from "./RunLog";

/** The share of its limit from which a run is close to being stopped. */
const CLOSE_TO_LIMIT = 0.9;
const RUN_FACTS = [
  "aa-run-facts tw:flex tw:flex-wrap tw:gap-[4px_18px] tw:m-0 tw:text-[.82rem] tw:[&_div]:flex",
  "tw:[&_div]:gap-1.5 tw:[&_dt]:text-muted tw:[&_dd]:m-0",
].join(" ");
const RUN_OPEN = [
  "aa-run-open tw:flex tw:flex-col tw:gap-2.5 tw:pt-1 tw:pr-3.5 tw:pb-3.5 tw:pl-9",
  "tw:[scroll-margin-top:120px] tw:[@media(max-width:700px)]:pl-3",
].join(" ");
const RUN_ERROR = [
  "aa-run-error tw:m-0 tw:py-1.5 tw:px-2.5 tw:border-l-3 tw:border-l-bad tw:bg-bad-soft tw:text-bad",
  "tw:text-[.86rem]",
].join(" ");
const RUN_ROW = [
  "aa-run-row tw:[&.aa-run-new]:[box-shadow:inset_3px_0_0_var(--ok)] tw:grid",
  "tw:grid-cols-[1em_7.2em_7.5em_5.2em_9.5em_3em_minmax(0,1fr)] tw:gap-2.5 tw:items-center tw:w-full",
  "tw:py-[7px] tw:px-3 tw:border-0 tw:[background:none] tw:text-[.82rem] tw:text-left tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[@media(max-width:700px)]:grid-cols-[1em_6em_7em_minmax(0,1fr)]",
].join(" ");
const RUN_ITEM = "aa-run-item tw:[&.aa-open]:bg-paper";
const RUN_COLD = "aa-run-cold tw:text-accent-deep tw:text-[.75rem] tw:[@media(max-width:700px)]:[.aa-run-row_&]:hidden";
/** What a list of runs sits in: its figures in the page's monospace. */
export const RUNS = [
  "aa-runs tw:[.aa-pagetabs_+_&]:mt-4.5 tw:flex tw:flex-col tw:gap-3",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:font-mono",
  "tw:[&_:is(code,.aa-run-when,.aa-run-time,.aa-run-memory,.aa-run-summary)]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[&_button]:[font:inherit] tw:[&_button]:text-inherit tw:[&_select]:[font:inherit]",
  "tw:[&_select]:text-inherit tw:[&_input]:[font:inherit] tw:[&_input]:text-inherit",
  "tw:[&_:is(button,select,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,select,input):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(button,select,input):focus-visible]:rounded-md",
].join(" ");
export const RUN_LIST = [
  "aa-run-list tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[&_>_li_+_li]:border-t tw:[&_>_li_+_li]:border-t-line",
].join(" ");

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

interface RunRowProps {
  run: RunInfo;
  isOpen: boolean;
  isNew: boolean;
  /** It's the run the address asks for, scrolled to when it opens. */
  isAsked: boolean;
  /** The run's own page. */
  pageAddress: string;
  onToggle: () => void;
  /** How long it may run, in ms: its time is drawn against it. */
  limitMs?: number;
  /** How long a run still going has run, in ms. */
  goingMs?: number | undefined;
}

/** A run's time as a share of how long the function may run, red from where it's close to being stopped. */
function TimeBar({ ms, limitMs, isGoing }: { ms: number; limitMs: number; isGoing: boolean }) {
  const share = Math.min(1, ms / limitMs);
  const tone = share >= CLOSE_TO_LIMIT ? "tw:bg-bad" : isGoing ? "tw:bg-accent" : "tw:bg-ok";
  return (
    <span
      class="aa-run-bar tw:block tw:h-[3px] tw:mt-1 tw:rounded-full tw:bg-paper-2 tw:overflow-hidden"
      title={`${Math.round(share * 100)}% of the ${runTime(limitMs)} it may run`}
    >
      <span class={`tw:block tw:h-full tw:rounded-full ${tone}`} style={{ width: `${share * 100}%` }} />
    </span>
  );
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

/** A run's line in a list, opening in place. */
export function RunRow({ run, isOpen, isNew, isAsked, pageAddress, onToggle, limitMs, goingMs }: RunRowProps) {
  const ms = run.duration_ms ?? goingMs ?? null;
  const classes = `${RUN_ROW}${isOpen ? " aa-on" : ""}${isNew ? " aa-run-new" : ""}`;
  return (
    <li class={isOpen ? `${RUN_ITEM} aa-open` : RUN_ITEM}>
      <button type="button" class={classes} aria-expanded={isOpen} onClick={onToggle}>
        <Icon of={ChevronRight} />
        <span class="aa-run-when tw:text-muted">{clock(run.start)}</span>
        <StatusPill run={run} />
        <span class="aa-run-time tw:text-right">
          {runTime(ms)}
          {limitMs && ms !== null ? <TimeBar ms={ms} limitMs={limitMs} isGoing={run.duration_ms === null} /> : null}
        </span>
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

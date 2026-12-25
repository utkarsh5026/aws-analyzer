/**
 * The Performance tab of a Lambda function's page, drawn from its runs as data
 * (GET /api/lambda_functions/functions/<name>/performance, server/lambda_performance.py): the verdict, the numbers its
 * runs come down to, every run as a dot under the timeout (lazy-loaded Recharts: a drag across it narrows the numbers
 * to that stretch, a click on a dot opens that run in the Logs tab), run times in bins, cold starts against warm runs,
 * the memory used against what it has, each container's memory, and the findings. The time (since=, until=), picked
 * with the TimePicker, is in the address; the memory worth trying opens the Cost tab's what-if.
 */

import { RotateCw, X } from "lucide-preact";
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PerformancePage } from "../../api/performance";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import type { RunsChartProps, TimeRange } from "../../charts/RunsChart";
import { actionLabel, overviewActionRoute } from "../../lib/overview";
import { COST_TAB, functionPage, LAMBDA, LOGS_TAB, PERFORMANCE_TAB, pageForAction } from "../../lib/pages";
import {
  changeWords,
  newestTimeout,
  runsBetween,
  runTime,
  stretchStats,
  tallestBin,
  typicalChange,
} from "../../lib/performance";
import { routeFor } from "../../lib/route";
import { describeWindow, readArgs, type TimeWindow, windowArgs, windowFromArgs } from "../../lib/timeWindow";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import {
  Counted,
  METER,
  METER_FILL,
  Fixes as SharedFixes,
  STRIP,
  Stat,
  type VerdictLink,
  VerdictPanel,
  whole,
} from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";

const PF_STRETCH = [
  "aa-pf-stretch tw:flex tw:flex-wrap tw:items-center tw:gap-[4px_8px] tw:mt-2 tw:mx-0 tw:mb-0",
  "tw:text-[.86rem] tw:[font-variant-numeric:tabular-nums]",
].join(" ");
const OV_LEGEND = [
  "aa-ov-legend tw:mt-1.5 tw:mx-0 tw:mb-0 tw:text-[.78rem] tw:flex tw:flex-wrap tw:items-center",
  "tw:gap-1",
].join(" ");
const OV_KEY = [
  "aa-ov-key tw:inline-block tw:w-2.5 tw:h-2.5 tw:rounded-xs tw:align-middle",
  "tw:[:where(&).aa-ov-part-0]:bg-accent",
  "tw:[:where(&).aa-ov-part-1]:[background:color-mix(in_srgb,var(--accent)_55%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-2]:[background:color-mix(in_srgb,var(--accent)_30%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-3]:bg-line-2 tw:[:where(&).aa-ov-part-4]:bg-line-2",
  "tw:[:where(&).aa-ov-part-5]:bg-line-2",
].join(" ");
const PF_KEY_WARM =
  "aa-pf-key-warm tw:[background:color-mix(in_srgb,var(--muted)_55%,transparent)] tw:[&]:rounded-[50%]";
const PF_BINS = [
  "aa-pf-bins tw:flex tw:flex-col tw:gap-[3px] tw:m-0 tw:p-0 tw:list-none tw:text-[.8rem]",
  "tw:[&_li]:grid tw:[&_li]:grid-cols-[9.5em_minmax(0,1fr)_3.5em] tw:[&_li]:gap-2",
  "tw:[&_li]:items-center",
].join(" ");
const PF_BIN_BAR = [
  "aa-pf-bin-bar tw:h-3 tw:rounded-[3px] tw:bg-paper tw:overflow-hidden tw:[&_span]:block",
  "tw:[&_span]:h-full tw:[&_span]:bg-line-2",
].join(" ");
const PF_METER = [
  "aa-pf-meter tw:relative tw:h-3.5 tw:rounded-[7px] tw:bg-paper tw:border tw:border-line",
  "tw:overflow-hidden tw:my-1.5 tw:mx-0",
].join(" ");
const PF_METER_USED = [
  "aa-pf-meter-used tw:absolute tw:inset-[0_auto_0_0] tw:bg-accent tw:opacity-75",
  "tw:[.aa-pf-meter.aa-tone-bad_&]:bg-bad",
].join(" ");
const PF_METER_MARK = [
  "aa-pf-meter-mark tw:absolute tw:-top-0.5 tw:-bottom-0.5 tw:border-l-2 tw:[border-left-style:dashed]",
  "tw:border-l-ink",
].join(" ");

const DEFAULT_WINDOW = "24h";
const PERCENT = 100;
const SMALLEST_BAR = 3;
const COLD_SHARE_WORTH_A_TONE = 0.05;
const SLOWER_WORTH_A_TONE = 0.2;
const NEAR_MEMORY = 0.9;
const SIDE_PANEL = `${OV_PANEL} aa-pf-panel tw:text-[.86rem] tw:[&_p]:my-1.5 tw:[&_p]:mx-0`;
const METER_MARK = [
  "aa-pf-mark tw:absolute tw:-top-1 tw:-bottom-1 tw:border-l-2 tw:border-dashed tw:border-l-ink tw:opacity-60",
].join(" ");

/** The time the address asks for (since=, until=), the last 24 hours when it asks for none it can read. */
export function performanceWindow(args: Record<string, string>, now: Date): TimeWindow {
  return windowFromArgs(args, now, DEFAULT_WINDOW, { allowDays: false });
}

/** GET /api/lambda_functions/functions/<name>/performance for a time. */
export function performanceAddress(name: string, window: TimeWindow, now: Date): string {
  const query = new URLSearchParams(readArgs(window, now));
  return `api/${LAMBDA}/functions/${encodeURIComponent(name)}/performance?${query}`;
}

/** The chart, loaded with import() the first time the tab draws, so the page's first load carries no Recharts. */
function useChart(): ComponentType<RunsChartProps> | null {
  const [chart, setChart] = useState<ComponentType<RunsChartProps> | null>(null);
  useEffect(() => {
    import("../../charts/RunsChart").then((module) => setChart(() => module.default));
  }, []);
  return chart;
}

function count(value: number, word: string): string {
  return `${value.toLocaleString("en-US")} ${word}${value === 1 ? "" : "s"}`;
}

function share(part: number, whole: number): string {
  return whole ? `${Math.round((part / whole) * PERCENT)}%` : "—";
}

function typicalNote(page: PerformancePage): { text: string; tone: string } {
  const change = typicalChange(page.stats.median_ms, page.before?.median_ms);
  if (change === null) return { text: "", tone: "" };
  const words = changeWords(page.stats.median_ms ?? 0, page.before?.median_ms ?? 0);
  return { text: words, tone: change >= SLOWER_WORTH_A_TONE ? "warn" : "" };
}

function Strip({ page }: { page: PerformancePage }) {
  const { stats } = page;
  const typical = typicalNote(page);
  const coldTone = stats.runs && stats.cold_starts / stats.runs >= COLD_SHARE_WORTH_A_TONE ? "warn" : "";
  const peak = page.memory_peak_mb;
  const memoryTone = peak >= NEAR_MEMORY * page.memory_mb ? "bad" : "";
  const ms = (value: number) => runTime(value);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={`Runs, ${page.window}`}>
        <dd>
          <Counted value={stats.runs} format={whole} />
        </dd>
      </Stat>
      <Stat label="Typical run" tone={typical.tone}>
        <dd>
          {stats.median_ms === null ? "—" : <Counted value={stats.median_ms} format={ms} />}
          {typical.text ? <small class={typical.tone ? "tw:text-warn!" : ""}>{typical.text}</small> : null}
        </dd>
      </Stat>
      <Stat label="1 in 10 takes">
        <dd>{stats.p90_ms === null ? "—" : <Counted value={stats.p90_ms} format={ms} />}</dd>
      </Stat>
      <Stat label="Hit the timeout" tone={stats.timeouts ? "bad" : ""}>
        <dd>
          <Counted value={stats.timeouts} format={whole} />
          <small>
            {stats.timeouts && stats.longest_ms !== null
              ? `others by ${runTime(stats.longest_ms)}`
              : `of ${page.timeout_s} s`}
          </small>
        </dd>
      </Stat>
      {peak ? (
        <Stat label="Memory used" tone={memoryTone}>
          <dd>
            <Counted value={peak} format={whole} />
            <small>{`of ${page.memory_mb.toLocaleString("en-US")} MB`}</small>
          </dd>
          <div class={METER} aria-hidden="true">
            <i class={METER_FILL} style={{ width: `${Math.min(peak / page.memory_mb, 1) * PERCENT}%` }} />
            {page.memory_to_try ? (
              <b
                class={METER_MARK}
                style={{ left: `${Math.min(page.memory_to_try / page.memory_mb, 1) * PERCENT}%` }}
              />
            ) : null}
          </div>
        </Stat>
      ) : null}
      <Stat label="Cold starts" tone={coldTone}>
        <dd>
          <Counted value={stats.cold_starts} format={whole} />
          <small>{share(stats.cold_starts, stats.runs)}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function verdictLinks(name: string, page: PerformancePage): VerdictLink[] {
  const hung = newestTimeout(page.runs);
  const links: VerdictLink[] = [];
  if (hung) {
    links.push({
      label: "See a run that hung",
      href: functionPage(name, LOGS_TAB, { request: hung.request_id }),
      isPrimary: !page.memory_to_try,
    });
  }
  if (page.memory_to_try) {
    const href = functionPage(name, COST_TAB, { memory: String(page.memory_to_try) });
    links.push({ label: `Try ${page.memory_to_try.toLocaleString("en-US")} MB`, href, isPrimary: true });
  }
  return links.slice(0, 2);
}

function rangeWords(range: TimeRange): string {
  const format = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${format(range.from)} to ${format(range.to)}`;
}

function Stretch({ page, range, onClear }: { page: PerformancePage; range: TimeRange | null; onClear: () => void }) {
  const runs = range ? runsBetween(page.runs, range.from, range.to) : page.runs;
  const stats = stretchStats(runs);
  const where = range ? `From ${rangeWords(range)}` : `The whole ${page.window}`;
  return (
    <p class={PF_STRETCH} role="status">
      <strong>{where}:</strong>
      {` ${count(stats.runs, "run")} · typical ${runTime(stats.medianMs)} · 1 in 10 ${runTime(stats.p90Ms)} · slowest ${runTime(stats.longestMs)}`}
      {stats.timeouts ? <span class="aa-pf-bad tw:text-bad">{` · ${count(stats.timeouts, "timeout")}`}</span> : null}
      {stats.cold ? ` · ${count(stats.cold, "cold start")}` : ""}
      {range ? (
        <button type="button" class={GHOST} onClick={onClear}>
          <Icon of={X} />
          Whole window
        </button>
      ) : (
        <span class={QUIET}> · drag across the chart to narrow these</span>
      )}
    </p>
  );
}

function RunsPart({ name, page }: { name: string; page: PerformancePage }) {
  const Chart = useChart();
  const [range, setRange] = useState<TimeRange | null>(null);
  const openRun = (run: { request_id: string }) => {
    location.hash = functionPage(name, LOGS_TAB, { request: run.request_id });
  };
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Every run">
      <div class={OV_PANEL_HEAD}>
        <h2>Every run</h2>
        <span>{`last ${page.window} · a dot a run, the timeout on top · click a dot to read its run`}</span>
      </div>
      {Chart ? (
        <Chart
          runs={page.runs}
          since={Date.parse(page.since)}
          until={Date.parse(page.until)}
          timeoutMs={page.timeout_s * 1000}
          range={range}
          onRange={setRange}
          onRun={openRun}
          typicalMs={page.stats.median_ms}
          beforeMs={page.before?.median_ms}
        />
      ) : (
        <p class={QUIET}>Drawing the chart…</p>
      )}
      <p class={OV_LEGEND}>
        <span class={`${OV_KEY} ${PF_KEY_WARM}`} /> warm{" "}
        <span class={`${OV_KEY} aa-pf-key-cold tw:bg-accent tw:[&]:rounded-[50%]`} /> cold start
        <span class={`${OV_KEY} aa-pf-key-failed tw:bg-bad tw:[&]:rounded-[50%]`} /> failed or timed out
      </p>
      <Stretch page={page} range={range} onClear={() => setRange(null)} />
    </section>
  );
}

function Histogram({ page }: { page: PerformancePage }) {
  if (!page.bins.length) return null;
  const tallest = tallestBin(page.bins);
  return (
    <section class={SIDE_PANEL} aria-label="Run times">
      <div class={OV_PANEL_HEAD}>
        <h2>How long runs take</h2>
      </div>
      <ul class={PF_BINS}>
        {page.bins.map((bin) => {
          const width = tallest ? Math.max((bin.runs / tallest) * PERCENT, bin.runs ? SMALLEST_BAR : 0) : 0;
          return (
            <li key={bin.low}>
              <span class="aa-pf-bin-label tw:text-muted tw:[font-variant-numeric:tabular-nums] tw:whitespace-nowrap">{`${runTime(bin.low)}–${runTime(bin.high)}`}</span>
              <span class={PF_BIN_BAR}>
                <span style={{ width: `${width}%` }} />
              </span>
              <span class="aa-pf-bin-count tw:text-right tw:[font-variant-numeric:tabular-nums]">
                {bin.runs.toLocaleString("en-US")}
              </span>
            </li>
          );
        })}
      </ul>
      {page.stats.timeouts ? (
        <p
          class={QUIET}
        >{`Not counted: ${count(page.stats.timeouts, "run")} that hit the ${page.timeout_s} s timeout.`}</p>
      ) : null}
    </section>
  );
}

function ColdWarmPart({ page }: { page: PerformancePage }) {
  const split = page.cold_warm;
  if (!split) return null;
  return (
    <section class={SIDE_PANEL} aria-label="Cold starts">
      <div class={OV_PANEL_HEAD}>
        <h2>Cold starts against warm runs</h2>
      </div>
      <p>
        {`${count(split.cold, "cold start")} and ${count(split.warm, "warm run")}. A cold start spent ${runTime(split.start_up_median_ms)} starting up (typically), then ran in ${runTime(split.cold_median_ms)}; a warm run took ${runTime(split.warm_median_ms)}. Starting up was ${share(split.start_up_share, 1)} of all the time runs took.`}
      </p>
    </section>
  );
}

function MemoryPart({ name, page }: { name: string; page: PerformancePage }) {
  const { memory_mb: memory, memory_peak_mb: peak, memory_to_try: toTry } = page;
  if (!peak) return null;
  const usedShare = Math.min(peak / memory, 1) * PERCENT;
  const markShare = toTry ? Math.min(toTry / memory, 1) * PERCENT : null;
  const tone = peak >= 0.9 * memory ? " aa-tone-bad" : "";
  const climbing = page.containers.filter((box) => box.climbing);
  return (
    <section class={SIDE_PANEL} aria-label="Memory">
      <div class={OV_PANEL_HEAD}>
        <h2>Memory</h2>
      </div>
      <p>{`The most a run used: ${peak.toLocaleString("en-US")} of the ${memory.toLocaleString("en-US")} MB it has (${share(peak, memory)}).`}</p>
      <div class={`${PF_METER}${tone}`} role="img" aria-label={`${peak} of ${memory} MB used at most`}>
        <span class={PF_METER_USED} style={{ width: `${usedShare}%` }} />
        {markShare !== null ? <span class={PF_METER_MARK} style={{ left: `${markShare}%` }} /> : null}
      </div>
      {toTry ? (
        <p>
          {`${toTry.toLocaleString("en-US")} MB would still leave room. `}
          <a href={functionPage(name, COST_TAB, { memory: String(toTry) })}>
            See what it would cost and how fast it might run
          </a>
        </p>
      ) : null}
      {climbing.length ? (
        <p class="aa-pf-warn tw:text-warn">
          {`Memory climbs run after run in ${count(climbing.length, "container")}: `}
          {climbing.map((box) => `${box.stream} ${box.first_mb}→${box.last_mb} MB over ${box.runs} runs`).join("; ")}
          {". Something keeps growing between runs (a list or cache at module level)."}
        </p>
      ) : null}
    </section>
  );
}

function Notes({ page }: { page: PerformancePage }) {
  const notes: string[] = [];
  if (page.truncated) {
    const from = page.covered_from ? new Date(page.covered_from).toLocaleString("en-GB") : "partway";
    notes.push(`The read stopped at the newest ${page.runs.length.toLocaleString("en-US")} runs, back to ${from}.`);
  }
  for (const [section, code] of Object.entries(page.errors)) notes.push(`Couldn't read ${section} (${code}).`);
  if (!notes.length) return null;
  return (
    <>
      {notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

function Fixes({ name, page, offered }: { name: string; page: PerformancePage; offered: Set<string> }) {
  return (
    <SharedFixes
      findings={page.findings}
      passing={page.passing}
      empty="Nothing to fix in its run times or memory."
      pageFor={(action) => pageForAction(name, action)}
      labelFor={(action) => actionLabel(name, action)}
      offered={offered}
    />
  );
}

function Body({ name, page, offered }: { name: string; page: PerformancePage; offered: Set<string> }) {
  if (!page.runs.length) {
    return (
      <p class={B_NOTE}>{`No runs in the last ${page.window}: nothing logged a REPORT line. Try a longer window.`}</p>
    );
  }
  return (
    <>
      {page.verdict ? (
        <VerdictPanel verdict={page.verdict} findings={page.findings} links={verdictLinks(name, page)} />
      ) : null}
      <Strip page={page} />
      <Notes page={page} />
      <RunsPart name={name} page={page} />
      <div class="aa-pf-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes name={name} page={page} offered={offered} />
        <aside
          class={`aa-pf-side tw:flex tw:flex-col tw:gap-3.5 tw:sticky tw:top-3 ${OV_ENTER}`}
          style={{ "--aa-step": 4 }}
        >
          <Histogram page={page} />
          <MemoryPart name={name} page={page} />
          <ColdWarmPart page={page} />
        </aside>
      </div>
    </>
  );
}

/** The Performance tab of `name`'s page, for the time its address asks (since=, until=; the last 24h by default). */
export function PerformanceTab({
  service,
  name,
  args,
}: {
  service: Service;
  name: string;
  args: Record<string, string>;
}) {
  const now = new Date();
  const window = performanceWindow(args, now);
  const read = useRead<PerformancePage>(performanceAddress(name, window, now));
  const pick = (picked: TimeWindow) => {
    location.hash = functionPage(name, PERFORMANCE_TAB, windowArgs(picked));
  };
  const reading = describeWindow(window, now).label.toLowerCase();
  const actions = {
    offered: new Set(service.commands.map((command) => command.name)),
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const report = routeFor(LAMBDA, "performance", { name, since: windowArgs(window).since ?? "", run: "1" });
  return (
    <ActionsContext.Provider value={actions}>
      <div class={OV}>
        <div class="aa-err-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <TimePicker id="aa-pf-time" value={window} onPick={pick} />
          <button type="button" class={GHOST} disabled={read.reading} onClick={read.readAgain}>
            {read.reading ? (
              "Reading…"
            ) : (
              <>
                <Icon of={RotateCw} />
                Read again
              </>
            )}
          </button>
          <a class={GHOST} href={report}>
            See it as a report
          </a>
        </div>
        {read.error ? <Trouble>{`Couldn't read its runs: ${read.error}`}</Trouble> : null}
        {!read.data && read.reading ? (
          <Waiting service="lambda_functions">{`Reading every run's REPORT line from the ${reading}, and as long again before…`}</Waiting>
        ) : null}
        {read.data ? <Body name={name} page={read.data} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

/**
 * The Performance tab of a Lambda function's page, drawn from its runs as data
 * (GET /api/lambda_functions/functions/<name>/performance, server/lambda_performance.py): the verdict, the numbers its
 * runs come down to, every run as a dot under the timeout (lazy-loaded Recharts: a drag across it narrows the numbers
 * to that stretch, a click on a dot opens that run in the Logs tab), run times in bins, cold starts against warm runs,
 * the memory used against what it has, each container's memory, and the findings. The window (since=) is in the
 * address; the memory worth trying opens the Cost tab's what-if.
 */

import { RotateCw, X } from "lucide-preact";
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PerformancePage } from "../../api/performance";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { Cards, Findings, Verdict } from "../../blocks/Shared";
import type { Action, Card } from "../../blocks/types";
import type { RunsChartProps, TimeRange } from "../../charts/RunsChart";
import { overviewActionRoute } from "../../lib/overview";
import { COST_TAB, functionPage, LAMBDA, LOGS_TAB, PERFORMANCE_TAB } from "../../lib/pages";
import { runsBetween, runTime, stretchStats, tallestBin } from "../../lib/performance";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { useRead } from "../useRead";

export const PERFORMANCE_WINDOWS = ["6h", "24h", "3d", "7d"];
const DEFAULT_WINDOW = "24h";
const PERCENT = 100;
const SMALLEST_BAR = 3;
const COLD_SHARE_WORTH_A_TONE = 0.05;

/** The window the address asks for, the default when it asks for none or one the tab doesn't offer. */
export function performanceWindow(since: string | undefined): string {
  return since && PERFORMANCE_WINDOWS.includes(since) ? since : DEFAULT_WINDOW;
}

/** GET /api/lambda_functions/functions/<name>/performance for a window. */
export function performanceAddress(name: string, since: string): string {
  return `api/${LAMBDA}/functions/${encodeURIComponent(name)}/performance?since=${encodeURIComponent(since)}`;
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

function headlineCards(page: PerformancePage): Card[] {
  const { stats } = page;
  const timeoutTone = stats.timeouts ? "bad" : "";
  const coldTone = stats.runs && stats.cold_starts / stats.runs >= COLD_SHARE_WORTH_A_TONE ? "warn" : "";
  return [
    { label: `Runs (${page.window})`, value: stats.runs.toLocaleString("en-US"), tone: "" },
    { label: "Typical run", value: runTime(stats.median_ms), tone: "" },
    { label: "1 in 10 takes", value: runTime(stats.p90_ms), tone: "" },
    { label: "Slowest finished", value: runTime(stats.longest_ms), tone: "" },
    { label: "Timed out", value: `${stats.timeouts} (${share(stats.timeouts, stats.runs)})`, tone: timeoutTone },
    { label: "Cold starts", value: `${stats.cold_starts} (${share(stats.cold_starts, stats.runs)})`, tone: coldTone },
  ];
}

function WindowPicker({ name, since }: { name: string; since: string }) {
  return (
    <nav class="aa-err-windows" aria-label="How far back to read">
      {PERFORMANCE_WINDOWS.map((window) => (
        <a
          key={window}
          href={functionPage(name, PERFORMANCE_TAB, { since: window })}
          class={window === since ? "aa-chip aa-on" : "aa-chip"}
          aria-current={window === since ? "true" : undefined}
        >
          {window}
        </a>
      ))}
    </nav>
  );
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
    <p class="aa-pf-stretch" role="status">
      <strong>{where}:</strong>
      {` ${count(stats.runs, "run")} · typical ${runTime(stats.medianMs)} · 1 in 10 ${runTime(stats.p90Ms)} · slowest ${runTime(stats.longestMs)}`}
      {stats.timeouts ? <span class="aa-pf-bad">{` · ${count(stats.timeouts, "timeout")}`}</span> : null}
      {stats.cold ? ` · ${count(stats.cold, "cold start")}` : ""}
      {range ? (
        <button type="button" class="aa-ghost" onClick={onClear}>
          <Icon of={X} />
          Whole window
        </button>
      ) : (
        <span class="aa-quiet"> · drag across the chart to narrow these</span>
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
    <section aria-label="Every run">
      <h2 class="aa-ov-h">Every run</h2>
      {Chart ? (
        <Chart
          runs={page.runs}
          since={Date.parse(page.since)}
          until={Date.parse(page.until)}
          timeoutMs={page.timeout_s * 1000}
          range={range}
          onRange={setRange}
          onRun={openRun}
        />
      ) : (
        <p class="aa-quiet">Drawing the chart…</p>
      )}
      <p class="aa-ov-legend">
        <span class="aa-ov-key aa-pf-key-warm" /> warm <span class="aa-ov-key aa-pf-key-cold" /> cold start
        <span class="aa-ov-key aa-pf-key-failed" /> failed or timed out
      </p>
      <Stretch page={page} range={range} onClear={() => setRange(null)} />
    </section>
  );
}

function Histogram({ page }: { page: PerformancePage }) {
  if (!page.bins.length) return null;
  const tallest = tallestBin(page.bins);
  return (
    <section aria-label="Run times">
      <h2 class="aa-ov-h">How long runs take</h2>
      <ul class="aa-pf-bins">
        {page.bins.map((bin) => {
          const width = tallest ? Math.max((bin.runs / tallest) * PERCENT, bin.runs ? SMALLEST_BAR : 0) : 0;
          return (
            <li key={bin.low}>
              <span class="aa-pf-bin-label">{`${runTime(bin.low)}–${runTime(bin.high)}`}</span>
              <span class="aa-pf-bin-bar">
                <span style={{ width: `${width}%` }} />
              </span>
              <span class="aa-pf-bin-count">{bin.runs.toLocaleString("en-US")}</span>
            </li>
          );
        })}
      </ul>
      {page.stats.timeouts ? (
        <p class="aa-quiet">{`Not counted: ${count(page.stats.timeouts, "run")} that hit the ${page.timeout_s} s timeout.`}</p>
      ) : null}
    </section>
  );
}

function ColdWarmPart({ page }: { page: PerformancePage }) {
  const split = page.cold_warm;
  if (!split) return null;
  return (
    <section aria-label="Cold starts">
      <h2 class="aa-ov-h">Cold starts against warm runs</h2>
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
    <section aria-label="Memory">
      <h2 class="aa-ov-h">Memory</h2>
      <p>{`The most a run used: ${peak.toLocaleString("en-US")} of the ${memory.toLocaleString("en-US")} MB it has (${share(peak, memory)}).`}</p>
      <div class={`aa-pf-meter${tone}`} role="img" aria-label={`${peak} of ${memory} MB used at most`}>
        <span class="aa-pf-meter-used" style={{ width: `${usedShare}%` }} />
        {markShare !== null ? <span class="aa-pf-meter-mark" style={{ left: `${markShare}%` }} /> : null}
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
        <p class="aa-pf-warn">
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
        <p key={note} class="aa-b-note aa-b-warn">
          {note}
        </p>
      ))}
    </>
  );
}

function Body({ name, page }: { name: string; page: PerformancePage }) {
  if (!page.runs.length) {
    return (
      <p class="aa-b-note">{`No runs in the last ${page.window}: nothing logged a REPORT line. Try a longer window.`}</p>
    );
  }
  const verdict = page.verdict;
  return (
    <>
      {verdict ? (
        <Verdict
          block={{
            kind: "verdict",
            headline: verdict.headline,
            detail: verdict.detail,
            tone: verdict.tone as "" | "ok" | "warn" | "bad",
            headline_parts: [{ text: verdict.headline }],
            detail_parts: verdict.detail ? [{ text: verdict.detail }] : [],
          }}
        />
      ) : null}
      <Cards block={{ kind: "cards", items: headlineCards(page) }} />
      <Notes page={page} />
      <RunsPart name={name} page={page} />
      <div class="aa-ov-pair">
        <Histogram page={page} />
        <div>
          <MemoryPart name={name} page={page} />
          <ColdWarmPart page={page} />
        </div>
      </div>
      <Findings
        block={{ kind: "findings", items: page.findings, empty: "Nothing to fix in its run times or memory." }}
      />
    </>
  );
}

/** The Performance tab of `name`'s page, for the window its address asks (since=, the last 24h by default). */
export function PerformanceTab({
  service,
  name,
  args,
}: {
  service: Service;
  name: string;
  args: Record<string, string>;
}) {
  const since = performanceWindow(args.since);
  const read = useRead<PerformancePage>(performanceAddress(name, since));
  const actions = {
    offered: new Set(service.commands.map((command) => command.name)),
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const report = routeFor(LAMBDA, "performance", { name, since, run: "1" });
  return (
    <ActionsContext.Provider value={actions}>
      <div class="aa-ov">
        <div class="aa-err-controls">
          <WindowPicker name={name} since={since} />
          <button type="button" class="aa-ghost" disabled={read.reading} onClick={read.readAgain}>
            {read.reading ? (
              "Reading…"
            ) : (
              <>
                <Icon of={RotateCw} />
                Read again
              </>
            )}
          </button>
          <a class="aa-ghost" href={report}>
            See it as a report
          </a>
        </div>
        {read.error ? <p class="aa-status aa-bad">{`Couldn't read its runs: ${read.error}`}</p> : null}
        {!read.data && read.reading ? (
          <p class="aa-quiet">{`Reading every run's REPORT line from the last ${since}, and the ${since} before…`}</p>
        ) : null}
        {read.data ? <Body name={name} page={read.data} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

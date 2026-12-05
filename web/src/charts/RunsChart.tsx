/**
 * The Performance tab's chart, in Recharts: every run as a dot by when it started and how long it ran, warm runs,
 * cold starts and runs that failed or timed out in their own colours, under the timeout as a dashed line. A drag
 * across it picks a stretch of time (the tab works out that stretch's numbers), and a click on a dot opens that run in
 * the Logs tab. Recharts doesn't say where along a scatter's time axis the pointer is, so the drag is read from the
 * pointer over the chart's box, the plot's edges known from charts/layout.ts's fixed margins and axis widths.
 * Loaded with import() when the tab opens, so the page's first load carries no Recharts.
 */

import { useRef, useState } from "preact/hooks";
import {
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { PageRun } from "../api/performance";
import { runTime } from "../lib/performance";
import { CHART, QUIET } from "../ui/look";
import { CHART_MARGIN, LEFT_AXIS_WIDTH, plotInset, RIGHT_AXIS_WIDTH } from "./layout";

const CHART_TIP = [
  "aa-chart-tip tw:flex tw:flex-col tw:gap-0.5 tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-surface tw:[box-shadow:var(--shadow)] tw:text-[.8rem]",
].join(" ");
const CHART_AXIS = [
  "aa-chart-axis tw:[&_text]:fill-muted tw:[&_text]:[font:.72rem_var(--mono)] tw:[&_line]:stroke-line-2",
  "tw:[&_path]:stroke-line-2",
].join(" ");
const CHART_TIMEOUT = [
  "aa-chart-timeout tw:[&_line]:stroke-bad tw:[&_line]:[stroke-width:1.5]",
  "tw:[&_line]:[stroke-dasharray:6_4]",
].join(" ");
const RUNS_WARM = [
  "aa-runs-warm",
  "tw:[&_:is(path,circle,.recharts-symbols)]:[fill:color-mix(in_srgb,var(--muted)_55%,transparent)]",
  "tw:[&_:is(path,circle)]:cursor-pointer",
].join(" ");
const RUNS_COLD = [
  "aa-runs-cold tw:[&_:is(path,circle,.recharts-symbols)]:fill-accent",
  "tw:[&_:is(path,circle)]:cursor-pointer",
].join(" ");
const RUNS_FAILED = [
  "aa-runs-failed tw:[&_:is(path,circle,.recharts-symbols)]:fill-bad",
  "tw:[&_:is(path,circle)]:cursor-pointer",
].join(" ");
const CHART_RANGE = [
  "aa-chart-range tw:[&_:is(rect,path)]:fill-accent tw:[&_:is(rect,path)]:[fill-opacity:.14]",
  "tw:[&_:is(rect,path)]:stroke-accent tw:[&_:is(rect,path)]:[stroke-opacity:.45]",
  "tw:[&:is(rect)]:fill-accent tw:[&:is(rect)]:[fill-opacity:.14] tw:[&:is(rect)]:stroke-accent",
  "tw:[&:is(rect)]:[stroke-opacity:.45] tw:[&:is(path)]:fill-accent tw:[&:is(path)]:[fill-opacity:.14]",
  "tw:[&:is(path)]:stroke-accent tw:[&:is(path)]:[stroke-opacity:.45]",
].join(" ");

const CHART_HEIGHT = 240;
const CHART_LEVEL = "aa-chart-level tw:fill-muted tw:[font:500_.72rem_var(--sans)]";
const MS_PER_SECOND = 1000;
const HEADROOM = 1.08;
const SMALLEST_DRAG_PX = 4;
const DOT_SIZE = 36;
const LANE_ROOM = 1.3;
const FAR_BELOW_TIMEOUT = 0.5;

/** A stretch of time, epoch ms, from <= to. */
export interface TimeRange {
  from: number;
  to: number;
}

export interface RunsChartProps {
  runs: PageRun[];
  since: number;
  until: number;
  timeoutMs: number;
  range: TimeRange | null;
  onRange: (range: TimeRange) => void;
  onRun: (run: PageRun) => void;
  /** The typical run now, and before, drawn as a level each (a solid line and a dashed one). */
  typicalMs?: number | null | undefined;
  beforeMs?: number | null | undefined;
}

interface Dot {
  at: number;
  seconds: number;
  run: PageRun;
}

function dotsOf(runs: PageRun[], keep: (run: PageRun) => boolean, ceiling = Number.POSITIVE_INFINITY): Dot[] {
  const dots: Dot[] = [];
  for (const run of runs) {
    if (!run.time || !keep(run)) continue;
    dots.push({ at: Date.parse(run.time), seconds: Math.min(run.duration_ms / MS_PER_SECOND, ceiling), run });
  }
  return dots;
}

/**
 * The chart's scale: up to the timeout, or, when runs hung to a timeout far above every run that finished, up to
 * the finished runs with the hung ones drawn in a lane on top (`lane`, the height they're drawn at), so the runs
 * that finished aren't squashed against the floor.
 */
export function runScale(runs: PageRun[], timeoutSeconds: number): { top: number; lane: number | null } {
  const finished = runs.filter((run) => run.status !== "timeout").map((run) => run.duration_ms / MS_PER_SECOND);
  const longest = Math.max(0, ...finished);
  const hung = runs.some((run) => run.status === "timeout");
  if (hung && longest > 0 && longest < FAR_BELOW_TIMEOUT * timeoutSeconds) {
    const top = longest * LANE_ROOM;
    return { top, lane: top * (1 - (LANE_ROOM - 1) / 3) };
  }
  return { top: Math.max(timeoutSeconds, longest) * HEADROOM, lane: null };
}

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function day(at: number): string {
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function RunTip({ active, payload }: TooltipContentProps) {
  const dot = payload?.[0]?.payload as Dot | undefined;
  if (!active || !dot) return null;
  const { run } = dot;
  const ended = run.status === "ok" ? "" : run.status === "timeout" ? " · timed out" : " · failed";
  return (
    <div class={CHART_TIP}>
      <strong>{`${day(dot.at)} ${new Date(dot.at).toLocaleTimeString("en-GB")}`}</strong>
      <span>{`${runTime(run.duration_ms)}${ended}`}</span>
      <span>{`${run.used_mb.toLocaleString("en-US")} of ${run.memory_mb.toLocaleString("en-US")} MB`}</span>
      {run.cold ? <span>{`cold start, ${runTime(run.init_ms)} starting up`}</span> : null}
      <span class={QUIET}>Click to open its lines</span>
    </div>
  );
}

/** Where a pointer is along the plot, as a time; the plot's edges are the chart's fixed margins and axis widths. */
function timeAt(box: HTMLElement, clientX: number, since: number, until: number): number {
  const inset = plotInset();
  const bounds = box.getBoundingClientRect();
  const width = Math.max(1, bounds.width - inset.left - inset.right);
  const share = Math.min(1, Math.max(0, (clientX - bounds.left - inset.left) / width));
  return since + share * (until - since);
}

/** A drag across the chart: where it started, as a pixel and a time, and the shaded stretch while it grows. */
function useTimeDrag(since: number, until: number, onRange: (range: TimeRange) => void) {
  const start = useRef<{ x: number; at: number } | null>(null);
  const [shown, setShown] = useState<TimeRange | null>(null);
  const begin = (box: HTMLElement, clientX: number) => {
    start.current = { x: clientX, at: timeAt(box, clientX, since, until) };
  };
  const move = (box: HTMLElement, clientX: number) => {
    const from = start.current;
    if (!from || Math.abs(clientX - from.x) < SMALLEST_DRAG_PX) return;
    const at = timeAt(box, clientX, since, until);
    setShown({ from: Math.min(from.at, at), to: Math.max(from.at, at) });
  };
  const finish = () => {
    if (shown) onRange(shown);
    start.current = null;
    setShown(null);
  };
  return { shown, begin, move, finish };
}

function Levels({
  typicalMs,
  beforeMs,
}: {
  typicalMs?: number | null | undefined;
  beforeMs?: number | null | undefined;
}) {
  return (
    <>
      {beforeMs ? (
        <ReferenceLine
          y={beforeMs / MS_PER_SECOND}
          className="aa-chart-before tw:[&_line]:stroke-muted tw:[&_line]:[stroke-dasharray:5_4]"
          label={{ value: `before ${runTime(beforeMs)}`, position: "insideBottomRight", className: CHART_LEVEL }}
        />
      ) : null}
      {typicalMs ? (
        <ReferenceLine
          y={typicalMs / MS_PER_SECOND}
          className="aa-chart-typical tw:[&_line]:stroke-ink tw:[&_line]:[stroke-width:1.5]"
          label={{ value: `typical ${runTime(typicalMs)}`, position: "insideTopLeft", className: CHART_LEVEL }}
        />
      ) : null}
    </>
  );
}

export default function RunsChart(props: RunsChartProps) {
  const { runs, since, until, timeoutMs, range, onRange, onRun } = props;
  const drag = useTimeDrag(since, until, onRange);
  const area = drag.shown ?? range;
  const timeoutSeconds = timeoutMs / MS_PER_SECOND;
  const { top, lane } = runScale(runs, timeoutSeconds);
  const warm = dotsOf(runs, (run) => run.status === "ok" && !run.cold);
  const cold = dotsOf(runs, (run) => run.status === "ok" && run.cold);
  const failed = dotsOf(runs, (run) => run.status !== "ok", lane ?? Number.POSITIVE_INFINITY);
  const limitAt = lane ?? timeoutSeconds;
  const limitWords = lane ? `hung until the ${timeoutSeconds} s timeout` : `timeout ${timeoutSeconds} s`;
  const open = (dot: unknown) => {
    const run = (dot as { payload?: Dot }).payload?.run;
    if (run) onRun(run);
  };
  return (
    <div
      class={`${CHART} aa-runs-chart`}
      role="img"
      aria-label="Every run by when it started and how long it took, under the timeout; drag across it to narrow the numbers, click a run to open it"
      onPointerDown={(event) => drag.begin(event.currentTarget, event.clientX)}
      onPointerMove={(event) => drag.move(event.currentTarget, event.clientX)}
      onPointerUp={drag.finish}
      onPointerLeave={drag.finish}
    >
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <ScatterChart margin={CHART_MARGIN}>
          {/* biome-ignore lint/complexity/noUselessFragments: preact/compat types a chart's children as one child */}
          <>
            <CartesianGrid vertical={false} className="aa-chart-grid tw:[&_line]:stroke-line" />
            <XAxis
              type="number"
              dataKey="at"
              domain={[since, until]}
              tickFormatter={(at: number) => (until - since > 86_400_000 * 1.5 ? day(at) : clock(at))}
              className={CHART_AXIS}
              minTickGap={32}
            />
            <YAxis
              type="number"
              dataKey="seconds"
              domain={[0, top]}
              width={LEFT_AXIS_WIDTH}
              unit=" s"
              tickFormatter={(seconds: number) => (seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds)))}
              className={CHART_AXIS}
            />
            <YAxis yAxisId="right" orientation="right" width={RIGHT_AXIS_WIDTH} tick={false} axisLine={false} />
            <ZAxis range={[DOT_SIZE, DOT_SIZE]} />
            <Tooltip cursor={false} content={(props) => <RunTip {...props} />} />
            <ReferenceLine
              y={limitAt}
              className={CHART_TIMEOUT}
              label={{
                value: limitWords,
                position: "insideTopLeft",
                className: "aa-chart-timeout-label tw:fill-bad tw:[font:600_.72rem_var(--mono)]",
              }}
            />
            <Levels typicalMs={props.typicalMs} beforeMs={props.beforeMs} />
            <Scatter data={warm} className={RUNS_WARM} isAnimationActive={false} onClick={open} />
            <Scatter data={cold} className={RUNS_COLD} isAnimationActive={false} onClick={open} />
            <Scatter data={failed} className={RUNS_FAILED} isAnimationActive={false} onClick={open} />
            {area ? <ReferenceArea x1={area.from} x2={area.to} className={CHART_RANGE} /> : null}
          </>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

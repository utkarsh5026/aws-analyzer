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
import { CHART_MARGIN, LEFT_AXIS_WIDTH, plotInset, RIGHT_AXIS_WIDTH } from "./layout";

const CHART_HEIGHT = 240;
const MS_PER_SECOND = 1000;
const HEADROOM = 1.08;
const SMALLEST_DRAG_PX = 4;
const DOT_SIZE = 36;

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
}

interface Dot {
  at: number;
  seconds: number;
  run: PageRun;
}

function dotsOf(runs: PageRun[], keep: (run: PageRun) => boolean): Dot[] {
  const dots: Dot[] = [];
  for (const run of runs) {
    if (!run.time || !keep(run)) continue;
    dots.push({ at: Date.parse(run.time), seconds: run.duration_ms / MS_PER_SECOND, run });
  }
  return dots;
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
    <div class="aa-chart-tip">
      <strong>{`${day(dot.at)} ${new Date(dot.at).toLocaleTimeString("en-GB")}`}</strong>
      <span>{`${runTime(run.duration_ms)}${ended}`}</span>
      <span>{`${run.used_mb.toLocaleString("en-US")} of ${run.memory_mb.toLocaleString("en-US")} MB`}</span>
      {run.cold ? <span>{`cold start, ${runTime(run.init_ms)} starting up`}</span> : null}
      <span class="aa-quiet">Click to open its lines</span>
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

export default function RunsChart({ runs, since, until, timeoutMs, range, onRange, onRun }: RunsChartProps) {
  const drag = useTimeDrag(since, until, onRange);
  const area = drag.shown ?? range;
  const timeoutSeconds = timeoutMs / MS_PER_SECOND;
  const longest = Math.max(0, ...runs.map((run) => run.duration_ms)) / MS_PER_SECOND;
  const top = Math.max(timeoutSeconds, longest) * HEADROOM;
  const warm = dotsOf(runs, (run) => run.status === "ok" && !run.cold);
  const cold = dotsOf(runs, (run) => run.status === "ok" && run.cold);
  const failed = dotsOf(runs, (run) => run.status !== "ok");
  const open = (dot: unknown) => {
    const run = (dot as { payload?: Dot }).payload?.run;
    if (run) onRun(run);
  };
  return (
    <div
      class="aa-chart aa-runs-chart"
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
            <CartesianGrid vertical={false} className="aa-chart-grid" />
            <XAxis
              type="number"
              dataKey="at"
              domain={[since, until]}
              tickFormatter={(at: number) => (until - since > 86_400_000 * 1.5 ? day(at) : clock(at))}
              className="aa-chart-axis"
              minTickGap={32}
            />
            <YAxis
              type="number"
              dataKey="seconds"
              domain={[0, top]}
              width={LEFT_AXIS_WIDTH}
              unit=" s"
              tickFormatter={(seconds: number) => (seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds)))}
              className="aa-chart-axis"
            />
            <YAxis yAxisId="right" orientation="right" width={RIGHT_AXIS_WIDTH} tick={false} axisLine={false} />
            <ZAxis range={[DOT_SIZE, DOT_SIZE]} />
            <Tooltip cursor={false} content={(props) => <RunTip {...props} />} />
            <ReferenceLine
              y={timeoutSeconds}
              className="aa-chart-timeout"
              label={{
                value: `timeout ${timeoutSeconds} s`,
                position: "insideTopLeft",
                className: "aa-chart-timeout-label",
              }}
            />
            <Scatter data={warm} className="aa-runs-warm" isAnimationActive={false} onClick={open} />
            <Scatter data={cold} className="aa-runs-cold" isAnimationActive={false} onClick={open} />
            <Scatter data={failed} className="aa-runs-failed" isAnimationActive={false} onClick={open} />
            {area ? <ReferenceArea x1={area.from} x2={area.to} className="aa-chart-range" /> : null}
          </>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

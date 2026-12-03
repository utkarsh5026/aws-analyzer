/**
 * The Errors tab's chart, in Recharts: calls (left axis) and failed calls (right axis, their own scale) per column,
 * the deploys as lines, and the range picked by dragging across it shaded. Hovering tells the tab which column the
 * pointer is on, so the lanes under it light up the same column; a drag tells it the range. Loaded with import()
 * when the tab opens, so the page's first load carries no Recharts.
 */

import { useRef, useState } from "preact/hooks";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  type MouseHandlerDataParam,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { type Column, type ColumnRange, columnLabel, type DeployMark, orderedRange } from "../lib/errors";
import { CHART } from "../ui/look";
import { CHART_MARGIN, LEFT_AXIS_WIDTH, RIGHT_AXIS_WIDTH } from "./layout";

const CHART_TIP = [
  "aa-chart-tip tw:flex tw:flex-col tw:gap-0.5 tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-surface tw:[box-shadow:var(--shadow)] tw:text-[.8rem]",
].join(" ");
const CHART_AXIS = [
  "aa-chart-axis tw:[&_text]:fill-muted tw:[&_text]:[font:.72rem_var(--mono)] tw:[&_line]:stroke-line-2",
  "tw:[&_path]:stroke-line-2",
].join(" ");
const CHART_DEPLOY = [
  "aa-chart-deploy tw:[&_line]:stroke-accent tw:[&_line]:[stroke-width:1.5]",
  "tw:[&_line]:[stroke-dasharray:4_3]",
].join(" ");
const CHART_RANGE = [
  "aa-chart-range tw:[&_:is(rect,path)]:fill-accent tw:[&_:is(rect,path)]:[fill-opacity:.14]",
  "tw:[&_:is(rect,path)]:stroke-accent tw:[&_:is(rect,path)]:[stroke-opacity:.45]",
  "tw:[&:is(rect)]:fill-accent tw:[&:is(rect)]:[fill-opacity:.14] tw:[&:is(rect)]:stroke-accent",
  "tw:[&:is(rect)]:[stroke-opacity:.45] tw:[&:is(path)]:fill-accent tw:[&:is(path)]:[fill-opacity:.14]",
  "tw:[&:is(path)]:stroke-accent tw:[&:is(path)]:[stroke-opacity:.45]",
].join(" ");

const CHART_HEIGHT = 190;
const CALLS_AXIS = "calls";
const FAILED_AXIS = "failed";

export interface ErrorsChartProps {
  columns: Column[];
  period: number;
  deploys: DeployMark[];
  range: ColumnRange | null;
  onRange: (range: ColumnRange) => void;
  onHover: (index: number | null) => void;
}

function columnAt(state: MouseHandlerDataParam): number | null {
  const label = state.activeLabel;
  return label === undefined ? null : Number(label);
}

/**
 * A drag across the chart: where it started and where the pointer is, until it's let go. Recharts keeps the handlers
 * it was given before the drag began, so the drag's ends live in refs every handler reads, and in state only so the
 * shaded range is drawn as it grows.
 */
function useDrag(onRange: (range: ColumnRange) => void) {
  const ends = useRef<{ from: number | null; to: number | null }>({ from: null, to: null });
  const [shown, setShown] = useState<ColumnRange | null>(null);
  const start = (index: number | null) => {
    ends.current = { from: index, to: null };
    setShown(null);
  };
  const move = (index: number | null) => {
    const { from } = ends.current;
    if (from === null || index === null) return;
    ends.current = { from, to: index };
    setShown(orderedRange(from, index));
  };
  const end = () => {
    const { from, to } = ends.current;
    const isRange = from !== null && to !== null && from !== to;
    if (isRange) onRange(orderedRange(from, to));
    ends.current = { from: null, to: null };
    setShown(null);
  };
  return { shown, start, move, end };
}

function ColumnTip({
  active,
  payload,
  label,
  period,
  columns,
}: TooltipContentProps & { period: number; columns: Column[] }) {
  const column = columns[Number(label)];
  if (!active || !payload?.length || !column) return null;
  return (
    <div class={CHART_TIP}>
      <strong>{columnLabel(column.start, period)}</strong>
      <span>{`${column.calls.toLocaleString()} calls`}</span>
      <span class="aa-chart-tip-bad tw:text-bad">{`${column.failed.toLocaleString()} failed`}</span>
    </div>
  );
}

export default function ErrorsChart({ columns, period, deploys, range, onRange, onHover }: ErrorsChartProps) {
  const drag = useDrag(onRange);
  const area = drag.shown ?? range;
  const tick = (index: number) => {
    const column = columns[index];
    return column ? columnLabel(column.start, period) : "";
  };
  return (
    <div
      class={CHART}
      role="img"
      aria-label="Calls and failed calls in each period; drag across it to narrow the causes below"
    >
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <ComposedChart
          data={columns}
          margin={CHART_MARGIN}
          barGap={1}
          onMouseDown={(state) => drag.start(columnAt(state))}
          onMouseMove={(state) => {
            onHover(columnAt(state));
            drag.move(columnAt(state));
          }}
          onMouseUp={drag.end}
          onMouseLeave={() => {
            onHover(null);
            drag.end();
          }}
        >
          {/* biome-ignore lint/complexity/noUselessFragments: preact/compat types a chart's children as one child */}
          <>
            <CartesianGrid vertical={false} className="aa-chart-grid tw:[&_line]:stroke-line" />
            <XAxis dataKey="index" tickFormatter={tick} minTickGap={24} className={CHART_AXIS} />
            <YAxis yAxisId={CALLS_AXIS} width={LEFT_AXIS_WIDTH} className={CHART_AXIS} allowDecimals={false} />
            <YAxis
              yAxisId={FAILED_AXIS}
              orientation="right"
              width={RIGHT_AXIS_WIDTH}
              className={`${CHART_AXIS} aa-chart-axis-bad tw:[&:is(html_*)_text]:fill-bad`}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ className: "aa-chart-cursor tw:fill-accent-soft" }}
              content={(props) => <ColumnTip {...props} period={period} columns={columns} />}
            />
            <Bar
              yAxisId={CALLS_AXIS}
              dataKey="calls"
              className="aa-chart-calls tw:[&_path]:fill-line-2"
              isAnimationActive={false}
            />
            <Bar
              yAxisId={FAILED_AXIS}
              dataKey="failed"
              className="aa-chart-failed tw:[&_path]:fill-bad"
              isAnimationActive={false}
            />
            {deploys.map((deploy) => (
              <ReferenceLine
                key={`${deploy.label}-${deploy.index}`}
                yAxisId={CALLS_AXIS}
                x={deploy.index}
                className={CHART_DEPLOY}
                label={{
                  value: deploy.label,
                  position: "insideTopLeft",
                  className: "aa-chart-deploy-label tw:fill-accent-deep tw:[font:600_.72rem_var(--mono)]",
                }}
              />
            ))}
            {area ? <ReferenceArea yAxisId={CALLS_AXIS} x1={area.from} x2={area.to} className={CHART_RANGE} /> : null}
          </>
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

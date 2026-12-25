/**
 * A Spark run's memory and CPU while it ran, from the metrics Glue sends CloudWatch: the driver's and the workers'
 * memory in use as shares of what they have, and the workers' CPU. It tells a run that ran out of memory from one that
 * had far more machines than work.
 */

import type { MetricPoint, RunPage } from "../../api/glue";
import { highestOf, type MetricKey, metricPath, tookTime } from "../../lib/glue";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { useWidth } from "../useWidth";

const HEIGHT = 180;
const LEFT = 40;
const RIGHT = 10;
const TOP = 10;
const BOTTOM = 22;
const PERCENT = 100;
const SHARES = [0, 0.25, 0.5, 0.75, 1];
const PLACES = [0, 0.5, 1];
const AXIS =
  "tw:[&_text]:fill-muted tw:[&_text]:text-[11px] tw:[&_line]:stroke-line tw:[&_line]:[stroke-dasharray:2_4]";
const DRAW = "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.2s_cubic-bezier(.2,.7,.2,1)_both]";
const KEY = "tw:inline-flex tw:items-center tw:gap-1.5 tw:[&_i]:w-3.5 tw:[&_i]:h-[3px] tw:[&_i]:rounded-sm";

const LINES: { key: MetricKey; label: string; colour: string }[] = [
  { key: "executor_heap", label: "Workers' memory", colour: "var(--accent)" },
  { key: "driver_heap", label: "Driver's memory", colour: "var(--ink)" },
  { key: "cpu", label: "Workers' CPU", colour: "var(--muted)" },
];

const percentOf = (share: number) => `${Math.round(share * PERCENT)}%`;

function Plot({ points, width }: { points: MetricPoint[]; width: number }) {
  const first = new Date(points[0]?.at ?? 0).getTime();
  const last = new Date(points.at(-1)?.at ?? 0).getTime();
  const span = width - LEFT - RIGHT;
  const x = (at: string) => LEFT + ((new Date(at).getTime() - first) / Math.max(last - first, 1)) * span;
  const y = (share: number) => TOP + (1 - Math.min(share, 1)) * (HEIGHT - TOP - BOTTOM);
  const anchors = ["start", "middle", "end"] as const;
  return (
    <svg width={width} height={HEIGHT} class="tw:block tw:overflow-visible" role="img" aria-label={spoken(points)}>
      <g class={AXIS}>
        {SHARES.map((share) => (
          <g key={share}>
            <line x1={LEFT} x2={width - RIGHT} y1={y(share)} y2={y(share)} />
            <text x={LEFT - 6} y={y(share) + 4} text-anchor="end">
              {percentOf(share)}
            </text>
          </g>
        ))}
        {PLACES.map((place, index) => (
          <text key={place} x={LEFT + place * span} y={HEIGHT - 6} text-anchor={anchors[index]}>
            {place ? `${tookTime(((last - first) / 1000) * place)} in` : "start"}
          </text>
        ))}
      </g>
      {LINES.map((line) => (
        <path
          key={line.key}
          d={metricPath(points, line.key, x, y)}
          pathLength={1}
          fill="none"
          stroke={line.colour}
          stroke-width={line.key === "cpu" ? 1.5 : 2}
          class={DRAW}
        />
      ))}
    </svg>
  );
}

function highestWords(points: MetricPoint[], key: MetricKey): string {
  const highest = highestOf(points, key);
  return highest === null ? "—" : percentOf(highest);
}

function spoken(points: MetricPoint[]): string {
  return LINES.map((line) => `${line.label} reached ${highestWords(points, line.key)}`).join(", ");
}

/** The chart, or why there's none. */
export function MetricsChart({ page }: { page: RunPage }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { points, use } = page;
  if (page.job.kind !== "Spark" && !points.length) return null;
  return (
    <section class={`${OV_PANEL} aa-gl-metrics ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Memory and CPU">
      <div class={OV_PANEL_HEAD}>
        <h2>Memory and CPU used</h2>
        {points.length > 1 ? (
          <span class="tw:flex tw:gap-4">
            {LINES.map((line) => (
              <span key={line.key} class={KEY}>
                <i style={{ background: line.colour }} />
                {`${line.label}, up to ${highestWords(points, line.key)}`}
              </span>
            ))}
          </span>
        ) : null}
      </div>
      {points.length > 1 ? (
        <>
          <div ref={box} class="tw:relative tw:mt-2">
            {width > 0 ? <Plot points={points} width={width} /> : <div style={{ height: `${HEIGHT}px` }} />}
          </div>
          {use ? (
            <p
              class={QUIET}
            >{`It had up to ${use.had} workers at work, and enough to do for ${use.needed} at its busiest.`}</p>
          ) : null}
        </>
      ) : (
        <p class={QUIET}>
          {page.is_measured
            ? "CloudWatch has no metrics for this run. One that ends within a minute or two sends none."
            : "The job doesn't send metrics. Switch on Job metrics on its Job details tab to see them from the next run on."}
        </p>
      )}
    </section>
  );
}

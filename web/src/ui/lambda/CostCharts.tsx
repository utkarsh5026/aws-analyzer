/**
 * The Cost tab's what-if chart, hand-drawn SVG: compute a month against memory, on a log scale of the sizes Lambda
 * allows. A solid line for code that waits on the network (as fast at any size) and a dashed one for code that
 * computes (slower with less CPU), the band between them, a red zone below the most a run used, the size it has now
 * as a ringed dot and the size picked as a marker. A click picks the nearest size; the slider beside it does the same
 * from the keyboard.
 */

import { niceTop } from "../../lib/overviewCharts";
import type { CurvePoint } from "../../lib/performance";
import { dollars, memoryLabel } from "../../lib/performance";
import { useWidth } from "../useWidth";

const HEIGHT = 220;
const LEFT = 46;
const RIGHT = 24;
const TOP = 24;
const BOTTOM = 26;
const MOST_LABELS = 7;
const PILL_WIDTH = 64;

interface CurveProps {
  points: CurvePoint[];
  now: number;
  nowCost: number;
  peak: number;
  picked: number;
  onPick: (memoryMb: number) => void;
}

function labelled(points: CurvePoint[]): CurvePoint[] {
  const every = Math.max(1, Math.ceil(points.length / MOST_LABELS));
  return points.filter((_, index) => index % every === 0 || index === points.length - 1);
}

function Curve({ points, width, now, nowCost, peak, picked, onPick }: CurveProps & { width: number }) {
  const sizes = points.map((point) => point.memoryMb);
  const least = Math.log(sizes[0] ?? 128);
  const most = Math.log(sizes.at(-1) ?? 10240);
  const x = (memoryMb: number) => LEFT + ((Math.log(memoryMb) - least) / (most - least || 1)) * (width - LEFT - RIGHT);
  const top = niceTop(Math.max(nowCost, ...points.map((point) => Math.max(point.fast, point.slow))));
  const y = (cost: number) => TOP + (1 - cost / top) * (HEIGHT - TOP - BOTTOM);
  const line = (pick: (point: CurvePoint) => number) =>
    points
      .map((point, index) => `${index ? "L" : "M"}${x(point.memoryMb).toFixed(1)} ${y(pick(point)).toFixed(1)}`)
      .join(" ");
  const back = [...points].reverse().map((point) => `L${x(point.memoryMb).toFixed(1)} ${y(point.slow).toFixed(1)}`);
  const band = `${line((point) => point.fast)} ${back.join(" ")} Z`;
  const chosen = points.find((point) => point.memoryMb === picked);
  const nearest = (clientX: number, box: DOMRect) => {
    const at = clientX - box.left;
    return sizes.reduce(
      (best, size) => (Math.abs(x(size) - at) < Math.abs(x(best) - at) ? size : best),
      sizes[0] ?? now,
    );
  };
  return (
    <svg
      width={width}
      height={HEIGHT}
      aria-hidden="true"
      class="aa-cost-curve tw:block tw:cursor-pointer tw:[&_text]:fill-muted tw:[&_text]:text-[11px]"
      onClick={(event) => onPick(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))}
    >
      {peak > (sizes[0] ?? 0) ? (
        <rect
          x={LEFT}
          y={TOP}
          width={Math.max(0, x(Math.min(peak, sizes.at(-1) ?? peak)) - LEFT)}
          height={HEIGHT - TOP - BOTTOM}
          class="tw:fill-bad-soft"
        />
      ) : null}
      {[0, top / 2, top].map((value) => (
        <g key={value}>
          <line
            x1={LEFT}
            x2={width - RIGHT}
            y1={y(value)}
            y2={y(value)}
            class="tw:stroke-line"
            stroke-dasharray={value ? "2 4" : undefined}
          />
          <text x={LEFT - 6} y={y(value) + 4} text-anchor="end">
            {dollars(value)}
          </text>
        </g>
      ))}
      {labelled(points).map((point) => (
        <text key={point.memoryMb} x={x(point.memoryMb)} y={HEIGHT - 8} text-anchor="middle">
          {memoryLabel(point.memoryMb)}
        </text>
      ))}
      <path d={band} class="tw:[fill:color-mix(in_srgb,var(--accent)_10%,transparent)]" />
      <path
        d={line((point) => point.fast)}
        fill="none"
        pathLength={1}
        class="aa-draw tw:stroke-accent tw:[stroke-width:2] tw:motion-safe:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.1s_cubic-bezier(.2,.7,.2,1)_.3s_both]"
      />
      <path
        d={line((point) => point.slow)}
        fill="none"
        class="tw:stroke-accent tw:[stroke-width:2] tw:[stroke-dasharray:5_4]"
      />
      <line x1={x(now)} x2={x(now)} y1={TOP} y2={HEIGHT - BOTTOM} class="tw:stroke-muted" stroke-dasharray="2 3" />
      <circle cx={x(now)} cy={y(nowCost)} r={5} class="tw:fill-surface tw:stroke-ink tw:[stroke-width:2]" />
      <text x={x(now) + 8} y={y(nowCost) - 8} class="tw:fill-ink! tw:font-semibold">{`now ${dollars(nowCost)}`}</text>
      {chosen && chosen.memoryMb !== now ? (
        <g class="aa-cost-picked">
          <line x1={x(picked)} x2={x(picked)} y1={TOP} y2={HEIGHT - BOTTOM} class="tw:stroke-accent" />
          <circle cx={x(picked)} cy={y(chosen.fast)} r={5} class="tw:fill-accent" />
          <circle
            cx={x(picked)}
            cy={y(chosen.slow)}
            r={5}
            class="tw:fill-surface tw:stroke-accent tw:[stroke-width:2]"
          />
          <rect
            x={x(picked) - PILL_WIDTH / 2}
            y={TOP - 20}
            width={PILL_WIDTH}
            height={18}
            rx={9}
            class="tw:fill-accent"
          />
          <text x={x(picked)} y={TOP - 7} text-anchor="middle" class="tw:fill-surface! tw:font-semibold">
            {`${memoryLabel(picked)}${picked < 1024 ? " MB" : ""}`}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

/** The what-if chart, as wide as its box. */
export function CostCurve(props: CurveProps) {
  const [box, width] = useWidth<HTMLDivElement>();
  return (
    <div
      ref={box}
      class="aa-cost-chart tw:min-w-0"
      role="img"
      aria-label={`Compute a month against memory: ${dollars(props.nowCost)} now at ${props.now} MB`}
    >
      {width ? <Curve {...props} width={width} /> : null}
    </div>
  );
}

/** What the chart's lines and zone mean. */
export function CurveLegend() {
  const key = "tw:inline-block tw:w-4 tw:h-0 tw:border-t-2 tw:border-accent tw:align-middle tw:mr-1.5";
  return (
    <p class="aa-cost-legend tw:flex tw:flex-wrap tw:gap-3.5 tw:mt-1.5 tw:mb-0 tw:text-[.78rem] tw:text-muted">
      <span>
        <i class={key} />
        if it waits on the network (as fast)
      </span>
      <span>
        <i class={`${key} tw:border-dashed`} />
        if it computes (slower with less CPU)
      </span>
      <span>
        <i class="tw:inline-block tw:w-2.5 tw:h-2.5 tw:rounded-xs tw:bg-bad-soft tw:align-middle tw:mr-1.5" />
        too small: runs used more
      </span>
    </p>
  );
}

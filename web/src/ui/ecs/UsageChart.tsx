/**
 * How much of their CPU and memory a service's tasks used, an hour at a time: the highest of each hour as a line, the
 * limit across the top once either comes near it, and a mark where each deployment began. Pointing at an hour says its
 * average and highest. It's what tells an app that leaks memory (a climb after each deployment) from one that's too big.
 */

import { useState } from "preact/hooks";
import type { EcsPage, UsagePoint } from "../../api/ecs";
import { daysWords, inDays } from "../../lib/dayWindow";
import { chartTop, dayTicks, deploysOn, momentWords, percentWords, usagePath } from "../../lib/ecs";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { useWidth } from "../useWidth";

const HEIGHT = 220;
const LEFT = 38;
const RIGHT = 10;
const TOP = 26;
const BOTTOM = 22;
const LABEL_Y = 11;
const FULL = 100;
const TICKS = 5;
const HIGH_MEMORY = 90;
const TIP = [
  "aa-ov-tip tw:absolute tw:top-0 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.78rem] tw:leading-[1.45] tw:whitespace-nowrap tw:-translate-x-1/2",
  "tw:shadow-[0_6px_20px_rgba(20,32,28,.18)] tw:[&_strong]:block",
].join(" ");
const AXIS =
  "tw:[&_text]:fill-muted tw:[&_text]:text-[11px] tw:[&_line]:stroke-line tw:[&_line]:[stroke-dasharray:2_4]";
const DRAW = "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.2s_cubic-bezier(.2,.7,.2,1)_both]";
const KEY = "tw:inline-flex tw:items-center tw:gap-1.5 tw:[&_i]:w-3.5 tw:[&_i]:h-[3px] tw:[&_i]:rounded-sm";

interface Scale {
  x: (index: number) => number;
  y: (percent: number) => number;
  width: number;
}

function Axis({ scale, points, top }: { scale: Scale; points: UsagePoint[]; top: number }) {
  const ticks = Array.from({ length: TICKS + 1 }, (_, step) => (top / TICKS) * step);
  return (
    <g class={AXIS}>
      {ticks.map((percent) => (
        <g key={percent}>
          <line x1={LEFT} x2={scale.width - RIGHT} y1={scale.y(percent)} y2={scale.y(percent)} />
          <text x={LEFT - 6} y={scale.y(percent) + 4} text-anchor="end">{`${Math.round(percent)}%`}</text>
        </g>
      ))}
      {dayTicks(points).map((tick) => (
        <text key={tick.index} x={scale.x(tick.index)} y={HEIGHT - 6} text-anchor="middle">
          {tick.label}
        </text>
      ))}
    </g>
  );
}

/** Where deployments began: a line each, its version beside it, the one before the right edge written to its left. */
function Deploys({ page, scale }: { page: EcsPage; scale: Scale }) {
  const span = scale.width - LEFT - RIGHT;
  return (
    <g class="aa-ecs-deploys tw:[&_line]:stroke-ink tw:[&_text]:fill-ink tw:[&_text]:text-[11px]">
      {deploysOn(page.usage, page.deployments).map((deploy) => {
        const x = LEFT + deploy.place * span;
        const isLate = deploy.place > 0.6;
        return (
          <g key={`${deploy.label}${deploy.place}`}>
            <line x1={x} x2={x} y1={LABEL_Y + 4} y2={HEIGHT - BOTTOM} stroke-opacity=".45" />
            <text x={isLate ? x - 5 : x + 5} y={LABEL_Y} text-anchor={isLate ? "end" : "start"}>
              {deploy.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Pointed({ point, x }: { point: UsagePoint; x: number }) {
  return (
    <div class={TIP} style={{ left: `${x}px` }}>
      <strong>{momentWords(point.time)}</strong>
      <span class="tw:block">{`Memory ${percentWords(point.memory_most)}, average ${percentWords(point.memory)}`}</span>
      <span class="tw:block">{`CPU ${percentWords(point.cpu_most)}, average ${percentWords(point.cpu)}`}</span>
    </div>
  );
}

function Plot({ page, width }: { page: EcsPage; width: number }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const points = page.usage;
  const top = chartTop(points);
  const span = width - LEFT - RIGHT;
  const scale: Scale = {
    width,
    x: (index) => LEFT + (index / Math.max(points.length - 1, 1)) * span,
    y: (percent) => TOP + (1 - percent / top) * (HEIGHT - TOP - BOTTOM),
  };
  const isHigh = (page.numbers.memory_peak ?? 0) >= HIGH_MEMORY;
  const point = pointed === null ? undefined : points[pointed];
  const pointAt = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const share = (event.clientX - box.left - LEFT) / span;
    setPointed(Math.round(Math.min(Math.max(share, 0), 1) * (points.length - 1)));
  };
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={`Memory reached ${percentWords(page.numbers.memory_peak)} and CPU ${percentWords(page.numbers.cpu_peak)} of what a task has ${inDays(page)}`}
        onPointerMove={pointAt}
        onPointerLeave={() => setPointed(null)}
      >
        <Axis scale={scale} points={points} top={top} />
        {top >= FULL ? (
          <line class="tw:stroke-bad" x1={LEFT} x2={width - RIGHT} y1={scale.y(FULL)} y2={scale.y(FULL)} />
        ) : null}
        <Deploys page={page} scale={scale} />
        <path
          d={usagePath(points, "cpu_most", scale.x, scale.y)}
          pathLength={1}
          fill="none"
          stroke="var(--muted)"
          stroke-width="1.5"
          class={DRAW}
        />
        <path
          d={usagePath(points, "memory_most", scale.x, scale.y)}
          pathLength={1}
          fill="none"
          stroke={isHigh ? "var(--bad)" : "var(--accent)"}
          stroke-width="2"
          class={DRAW}
        />
        {pointed !== null ? (
          <line class="tw:stroke-line-2" x1={scale.x(pointed)} x2={scale.x(pointed)} y1={TOP} y2={HEIGHT - BOTTOM} />
        ) : null}
      </svg>
      {point && pointed !== null ? <Pointed point={point} x={scale.x(pointed)} /> : null}
    </>
  );
}

/** The chart, or why there's none. */
export function UsageChart({ page }: { page: EcsPage }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const isHigh = (page.numbers.memory_peak ?? 0) >= HIGH_MEMORY;
  return (
    <section class={`${OV_PANEL} aa-ecs-usage ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="CPU and memory">
      <div class={OV_PANEL_HEAD}>
        <h2>Share of its CPU and memory used</h2>
        <span class="tw:flex tw:gap-4">
          <span class={KEY}>
            <i style={{ background: isHigh ? "var(--bad)" : "var(--accent)" }} />
            Memory
          </span>
          <span class={KEY}>
            <i style={{ background: "var(--muted)" }} />
            CPU
          </span>
          <span>{`highest of each hour, ${daysWords(page)}`}</span>
        </span>
      </div>
      {page.usage.length > 1 ? (
        <div ref={box} class="tw:relative tw:mt-2">
          {width > 0 ? <Plot page={page} width={width} /> : <div style={{ height: `${HEIGHT}px` }} />}
        </div>
      ) : (
        <p class={QUIET}>CloudWatch has no numbers for it: they come only while a task runs.</p>
      )}
    </section>
  );
}

/**
 * An instance's load over time: the sessions at work or waiting at once, stacked by what they waited for, against
 * the line of its vCPUs, the most it can run at once. What's above the line waits its turn. The statement picked under the
 * chart is drawn over it, so its part of each moment shows.
 */

import { useState } from "preact/hooks";
import type { LoadHistory, LoadPage, PageQuery } from "../../api/rds";
import { momentWords } from "../../lib/ecs";
import { clockTicks, type LoadBand, linePath, loadBands, loadCeiling, sessionsWords, waitColour } from "../../lib/rds";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { useWidth } from "../useWidth";

const HEIGHT = 260;
const LEFT = 34;
const RIGHT = 8;
const TOP = 12;
const BOTTOM = 28;
const TICK_HOURS = 3;
const LONG_DAYS_TICK_HOURS = 24;
const HOURS_A_DAY = 24;
const TIP = [
  "aa-ov-tip tw:absolute tw:top-4 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-2 tw:px-3",
  "tw:text-[.78rem] tw:leading-[1.5] tw:w-[230px] tw:shadow-[0_6px_20px_rgba(43,38,34,.18)]",
].join(" ");
const WORDS = "tw:[&_text]:fill-muted tw:[&_text]:text-[11px]";
const DRAW = "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_.9s_cubic-bezier(.2,.7,.2,1)_both]";
const RISE =
  "tw:[transform-box:fill-box] tw:[transform-origin:50%_100%] tw:motion-safe:[animation:aa-grow-up_.8s_cubic-bezier(.2,.7,.2,1)_both]";

interface ChartProps {
  load: LoadPage;
  history: LoadHistory;
  picked: PageQuery;
  /** The time it covers, in words. */
  when: string;
}

function scaleOf({ load, history }: ChartProps, width: number) {
  const most = loadCeiling(history, load.vcpus);
  const step = (width - LEFT - RIGHT) / Math.max(history.times.length - 1, 1);
  return {
    most,
    step,
    x: (index: number) => LEFT + index * step,
    y: (value: number) => TOP + (1 - value / most) * (HEIGHT - TOP - BOTTOM),
  };
}

type Scale = ReturnType<typeof scaleOf>;

function bandPath(band: LoadBand, { x, y }: Scale): string {
  const top = band.to.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  const base = band.from.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).reverse();
  return `M${top.join("L")}L${base.join("L")}Z`;
}

/** The hours and the sessions, under the line of what it can run at once. */
function Axis({ history, scale, width }: { history: LoadHistory; scale: Scale; width: number }) {
  const isLong = history.minutes * history.times.length > HOURS_A_DAY * 60;
  const amounts = Array.from({ length: Math.min(Math.ceil(scale.most), 6) }, (_, place) =>
    Math.round((place * Math.ceil(scale.most)) / Math.min(Math.ceil(scale.most), 6)),
  ).filter((value) => value < scale.most);
  return (
    <g class={WORDS}>
      {amounts.map((value) => (
        <g key={value}>
          <line x1={LEFT} x2={width - RIGHT} y1={scale.y(value)} y2={scale.y(value)} stroke="var(--line)" />
          <text x={LEFT - 8} y={scale.y(value) + 4} text-anchor="end">
            {value}
          </text>
        </g>
      ))}
      {clockTicks(history.times, isLong ? LONG_DAYS_TICK_HOURS : TICK_HOURS).map((tick) => (
        <text key={tick.index} x={scale.x(tick.index)} y={HEIGHT - 8} text-anchor="middle">
          {isLong ? momentWords(history.times[tick.index] as string).split(",")[0] : tick.label}
        </text>
      ))}
    </g>
  );
}

/** The line of its vCPUs, with everything above it in red: sessions it couldn't run then. */
function Limit({ vcpus, tops, scale, width }: { vcpus: number; tops: number[]; scale: Scale; width: number }) {
  const level = scale.y(vcpus);
  return (
    <g>
      <clipPath id="aa-db-over">
        <rect x={LEFT} y={0} width={width - LEFT - RIGHT} height={level} />
      </clipPath>
      <path
        d={linePath(tops, scale.x, scale.y)}
        fill="none"
        stroke="var(--bad)"
        stroke-width="2.5"
        clip-path="url(#aa-db-over)"
      />
      <line
        x1={LEFT}
        x2={width - RIGHT}
        y1={level}
        y2={level}
        stroke="var(--bad)"
        stroke-width="1.5"
        stroke-dasharray="6 4"
      />
      <text x={LEFT + 6} y={level - 7} class="tw:fill-bad tw:text-[11.5px] tw:font-semibold">
        {`${vcpus} vCPU${vcpus === 1 ? "" : "s"}: the most it can run at once`}
      </text>
    </g>
  );
}

function Tip({ at, props, scale, width }: { at: number; props: ChartProps; scale: Scale; width: number }) {
  const { load, history, picked } = props;
  const total = history.waits.reduce((sum, wait) => sum + (wait.values[at] ?? 0), 0);
  const isOver = load.vcpus !== null && total > load.vcpus;
  const isRight = scale.x(at) > width / 2;
  return (
    <div class={TIP} style={{ left: `${scale.x(at)}px`, translate: isRight ? "calc(-100% - 14px) 0" : "14px 0" }}>
      <strong class="tw:block">{momentWords(history.times[at] as string)}</strong>
      <span class="tw:block tw:mb-1">{`${sessionsWords(total)} at once${isOver ? ", more than it can run" : ""}`}</span>
      {history.waits
        .filter((wait) => (wait.values[at] ?? 0) >= 0.005)
        .map((wait) => (
          <span key={wait.says} class="tw:flex tw:items-center tw:gap-1.5">
            <i class="tw:w-2 tw:h-2 tw:rounded-[2px]" style={{ background: waitColour(wait.says) }} />
            {wait.says}
            <span class="tw:ml-auto">{sessionsWords(wait.values[at] ?? 0)}</span>
          </span>
        ))}
      {picked.over_time.length ? (
        <span class="tw:flex tw:mt-1 tw:pt-1 tw:border-t tw:border-current/20">
          The statement picked
          <span class="tw:ml-auto">{sessionsWords(picked.over_time[at] ?? 0)}</span>
        </span>
      ) : null}
    </div>
  );
}

function Plot({ width, ...props }: ChartProps & { width: number }) {
  const { load, history, picked } = props;
  const [at, setAt] = useState<number | null>(null);
  const scale = scaleOf(props, width);
  const bands = loadBands(history);
  const tops = bands.at(-1)?.to ?? [];
  const pointAt = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = Math.round((event.clientX - box.left - LEFT) / scale.step);
    setAt(place >= 0 && place < history.times.length ? place : null);
  };
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={`Sessions at work at once over ${load.hours} hours. ${load.verdict.detail}`}
        onPointerMove={pointAt}
        onPointerLeave={() => setAt(null)}
      >
        <Axis history={history} scale={scale} width={width} />
        <g class={RISE}>
          {bands.map((band) => (
            <path key={band.says} d={bandPath(band, scale)} fill={waitColour(band.says)} fill-opacity=".5" />
          ))}
        </g>
        {load.vcpus ? <Limit vcpus={load.vcpus} tops={tops} scale={scale} width={width} /> : null}
        <path
          key={picked.id}
          d={linePath(picked.over_time, scale.x, scale.y)}
          pathLength={1}
          fill="none"
          stroke="var(--ink)"
          stroke-width="2"
          class={`aa-db-picked ${DRAW}`}
        />
        {at === null ? null : (
          <line
            x1={scale.x(at)}
            x2={scale.x(at)}
            y1={TOP}
            y2={HEIGHT - BOTTOM}
            stroke="var(--ink)"
            stroke-opacity=".4"
          />
        )}
      </svg>
      {at === null ? null : <Tip at={at} props={props} scale={scale} width={width} />}
    </>
  );
}

export function LoadChart(props: ChartProps) {
  const { history, picked, when } = props;
  const [box, width] = useWidth<HTMLDivElement>();
  return (
    <section class={`${OV_PANEL} aa-db-load ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Its load over time">
      <div class={OV_PANEL_HEAD}>
        <h2>{history.peak ? `Busiest on ${momentWords(history.peak.at)}` : "Its load"}</h2>
        <span>{`sessions working or waiting at once · ${when}`}</span>
      </div>
      <div ref={box} class="tw:relative tw:mt-2">
        {width > 0 ? <Plot {...props} width={width} /> : <div style={{ height: `${HEIGHT}px` }} />}
      </div>
      <p class="tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:mt-2 tw:mb-0 tw:text-[.8rem] tw:text-muted">
        {history.waits.map((wait) => (
          <span key={wait.says} class="tw:inline-flex tw:items-center tw:gap-1.5">
            <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[2px] tw:opacity-70" style={{ background: waitColour(wait.says) }} />
            {wait.says}
          </span>
        ))}
        {picked.over_time.length ? (
          <span class="tw:inline-flex tw:items-center tw:gap-1.5">
            <i class="tw:w-3.5 tw:h-0.5 tw:bg-ink" />
            The statement picked below
          </span>
        ) : null}
      </p>
    </section>
  );
}

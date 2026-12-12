/**
 * "The last 10 minutes": how busy the CPUs, memory and GPU were, a point every few seconds, drawn as SVG in the page
 * (CPU as a line over a soft area, memory as a fainter line, the GPU dashed), on a 0 to 100% scale, the busiest burst
 * of work named by the notebook that ran it. Pointing at the chart reads out the moment under the pointer. It moves on
 * as the live stream adds points, and draws itself in once, unless the reader asked for reduced motion.
 */

import { useState } from "preact/hooks";
import type { MachinePoint } from "../../api/sagemaker";
import { smoothPath } from "../../lib/overviewCharts";
import { biggestBurst, burstWords, spanWords } from "../../lib/thisMachine";
import { useWidth } from "../useWidth";

const HEIGHT = 200;
const LEFT = 36;
const RIGHT = 10;
const TOP = 12;
const BOTTOM = 22;
const PERCENT = 100;
const SECOND = 1000;
const GRID = [0, 25, 50, 75, 100];
const TIP_HALF = 80;

const AXIS = [
  "aa-mx-axis tw:[&_line]:stroke-line tw:[&_text]:fill-muted tw:[&_text]:text-[10.5px]",
  "tw:[&_text]:[font-family:var(--mono)]",
].join(" ");
const TIP = [
  "aa-mx-tip tw:absolute tw:top-1 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.76rem] tw:leading-[1.5] tw:whitespace-nowrap tw:-translate-x-1/2 tw:shadow-[0_6px_20px_rgba(43,38,34,.18)]",
].join(" ");
const LEGEND = [
  "aa-mx-legend tw:flex tw:flex-wrap tw:gap-4.5 tw:mt-2 tw:text-[.78rem] tw:text-muted",
  "tw:[&_i]:inline-block tw:[&_i]:w-3.5 tw:[&_i]:h-0.5 tw:[&_i]:mr-1.5 tw:[&_i]:align-middle",
].join(" ");
const DRAW = "tw:motion-safe:[animation:aa-fade-in_.8s_ease_both]";

type Point = [number, number];

interface Scale {
  x: (at: string) => number;
  y: (share: number) => number;
  first: number;
  last: number;
}

function scaleOf(points: MachinePoint[], width: number, seconds: number): Scale {
  const last = Date.parse(points[points.length - 1]?.at ?? new Date().toISOString());
  const first = last - seconds * SECOND;
  const across = Math.max(width - LEFT - RIGHT, 1);
  return {
    x: (at) => LEFT + ((Date.parse(at) - first) / (last - first || 1)) * across,
    y: (share) => TOP + (1 - Math.min(Math.max(share, 0), 1)) * (HEIGHT - TOP - BOTTOM),
    first,
    last,
  };
}

function lineOf(points: MachinePoint[], scale: Scale, value: (point: MachinePoint) => number | null): Point[] {
  const line: Point[] = [];
  for (const point of points) {
    const share = value(point);
    if (share !== null) line.push([scale.x(point.at), scale.y(share)]);
  }
  return line;
}

function Grid({ scale, width }: { scale: Scale; width: number }) {
  const times: [string, number, string][] = [
    ["10 min ago", scale.x(new Date(scale.first).toISOString()), "start"],
    ["5 min ago", (LEFT + width - RIGHT) / 2, "middle"],
    ["now", width - RIGHT, "end"],
  ];
  return (
    <g class={AXIS}>
      {GRID.map((percent) => (
        <g key={percent}>
          <line x1={LEFT} x2={width - RIGHT} y1={scale.y(percent / PERCENT)} y2={scale.y(percent / PERCENT)} />
          <text x={LEFT - 6} y={scale.y(percent / PERCENT) + 3.5} text-anchor="end">{`${percent}%`}</text>
        </g>
      ))}
      {times.map(([label, x, anchor]) => (
        <text key={label} x={x} y={HEIGHT - 5} text-anchor={anchor}>
          {label}
        </text>
      ))}
    </g>
  );
}

function BurstMark({ points, scale }: { points: MachinePoint[]; scale: Scale }) {
  const burst = biggestBurst(points);
  const peak = burst ? points[burst.peak] : undefined;
  if (!burst || !peak) return null;
  const x = scale.x(peak.at);
  return (
    <g class="aa-mx-burst">
      <line x1={x} x2={x} y1={TOP + 14} y2={scale.y(0)} stroke="var(--muted)" stroke-dasharray="2 3" />
      <text
        x={x}
        y={TOP + 8}
        text-anchor="middle"
        class="tw:fill-ink tw:text-[11.5px] tw:[paint-order:stroke] tw:[stroke:var(--surface)] tw:[stroke-width:4px]"
      >
        {burstWords(burst)}
      </text>
    </g>
  );
}

function nearest(points: MachinePoint[], scale: Scale, x: number): MachinePoint | undefined {
  let best: MachinePoint | undefined;
  for (const point of points) {
    if (!best || Math.abs(scale.x(point.at) - x) < Math.abs(scale.x(best.at) - x)) best = point;
  }
  return best;
}

function percentWords(share: number | null): string {
  return share === null ? "—" : `${Math.round(share * PERCENT)}%`;
}

function Tip({ point, scale, width }: { point: MachinePoint; scale: Scale; width: number }) {
  const x = Math.min(Math.max(scale.x(point.at), TIP_HALF), width - TIP_HALF);
  const ago = (scale.last - Date.parse(point.at)) / SECOND;
  return (
    <div class={TIP} style={{ left: `${x}px` }}>
      <strong class="tw:block">{ago < 1 ? "now" : `${spanWords(ago)} ago`}</strong>
      {`CPU ${percentWords(point.cpu)} · memory ${percentWords(point.memory)}`}
      {point.gpu !== null ? ` · GPU ${percentWords(point.gpu)}` : ""}
    </div>
  );
}

function Lines({ points, scale, hasGpu }: { points: MachinePoint[]; scale: Scale; hasGpu: boolean }) {
  const cpu = lineOf(points, scale, (point) => point.cpu);
  const memory = lineOf(points, scale, (point) => point.memory);
  const gpu = lineOf(points, scale, (point) => point.gpu);
  const cpuPath = smoothPath(cpu);
  const first = cpu[0];
  const last = cpu[cpu.length - 1];
  const area = first && last ? `${cpuPath}L${last[0]},${scale.y(0)}L${first[0]},${scale.y(0)}Z` : "";
  return (
    <g class={DRAW}>
      {area ? <path d={area} fill="color-mix(in srgb, var(--accent) 10%, transparent)" /> : null}
      {hasGpu ? (
        <path d={smoothPath(gpu)} fill="none" stroke="var(--warn)" stroke-width="1.6" stroke-dasharray="4 4" />
      ) : null}
      <path d={smoothPath(memory)} fill="none" stroke="var(--ink)" stroke-width="1.6" opacity=".5" />
      <path d={cpuPath} fill="none" stroke="var(--accent)" stroke-width="2" />
      {last ? <circle class="aa-mx-now" cx={last[0]} cy={last[1]} r="3.5" fill="var(--accent)" /> : null}
    </g>
  );
}

/** The chart of the last `seconds`, the points it has so far. */
export function MachineChart({ points, seconds }: { points: MachinePoint[]; seconds: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [pointedAt, setPointedAt] = useState<MachinePoint | null>(null);
  const hasGpu = points.some((point) => point.gpu !== null);
  const scale = scaleOf(points, width, seconds);
  const onMove = (event: PointerEvent) => {
    const bounds = (event.currentTarget as Element).getBoundingClientRect();
    setPointedAt(nearest(points, scale, event.clientX - bounds.left) ?? null);
  };
  return (
    <>
      <div ref={box} class="aa-mx-chart tw:relative" onPointerMove={onMove} onPointerLeave={() => setPointedAt(null)}>
        {width && points.length ? (
          <svg width={width} height={HEIGHT} class="tw:block tw:overflow-visible" aria-hidden="true">
            <Grid scale={scale} width={width} />
            <Lines points={points} scale={scale} hasGpu={hasGpu} />
            <BurstMark points={points} scale={scale} />
            {pointedAt ? (
              <line
                x1={scale.x(pointedAt.at)}
                x2={scale.x(pointedAt.at)}
                y1={TOP}
                y2={scale.y(0)}
                stroke="var(--line-2)"
              />
            ) : null}
          </svg>
        ) : (
          <div style={{ height: `${HEIGHT}px` }} />
        )}
        {pointedAt && width ? <Tip point={pointedAt} scale={scale} width={width} /> : null}
      </div>
      <div class={LEGEND}>
        <span>
          <i class="tw:bg-accent" />
          CPU busy
        </span>
        <span>
          <i class="tw:bg-ink tw:opacity-50" />
          Memory used
        </span>
        {hasGpu ? (
          <span>
            <i class="tw:[background:repeating-linear-gradient(90deg,var(--warn)_0_4px,transparent_4px_8px)]" />
            GPU busy
          </span>
        ) : null}
      </div>
    </>
  );
}

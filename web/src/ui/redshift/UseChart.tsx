/**
 * How hard a warehouse worked, an hour at a time. A cluster's CPU as a line with its disk behind it, in percent; a
 * Serverless workgroup's RPU-hours as bars, since those are what it's billed for. Under either, a strip that's filled in
 * the hours someone was connected: the gaps in it are hours a cluster is paid for and nobody uses.
 */

import { useState } from "preact/hooks";
import type { HourUse, WarehousePage } from "../../api/redshift";
import { daysWords, inDays } from "../../lib/dayWindow";
import { dayTicks, momentWords, percentWords } from "../../lib/ecs";
import { hourPath, idleStretches, isServerless, rpuTop, rpuWords, wasUsed } from "../../lib/redshift";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { useWidth } from "../useWidth";

const HEIGHT = 250;
const LEFT = 44;
const RIGHT = 10;
const TOP = 12;
const STRIP_HEIGHT = 10;
const STRIP_Y = 210;
const BOTTOM = 52;
const FULL = 100;
const TICKS = 4;
const BAR_GAP = 0.25;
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
  /** The left edge of an hour, and how wide one is. */
  x: (index: number) => number;
  step: number;
  y: (value: number) => number;
  width: number;
}

function Axis({ scale, hours, top, unit }: { scale: Scale; hours: HourUse[]; top: number; unit: string }) {
  const ticks = Array.from({ length: TICKS + 1 }, (_, step) => (top / TICKS) * step);
  return (
    <g class={AXIS}>
      {ticks.map((value) => (
        <g key={value}>
          <line x1={LEFT} x2={scale.width - RIGHT} y1={scale.y(value)} y2={scale.y(value)} />
          <text x={LEFT - 6} y={scale.y(value) + 4} text-anchor="end">{`${Number(value.toPrecision(3))}${unit}`}</text>
        </g>
      ))}
      {dayTicks(hours).map((tick) => (
        <text key={tick.index} x={scale.x(tick.index)} y={HEIGHT - 6} text-anchor="middle">
          {tick.label}
        </text>
      ))}
    </g>
  );
}

function Lines({ hours, scale }: { hours: HourUse[]; scale: Scale }) {
  const middle = (index: number) => scale.x(index) + scale.step / 2;
  return (
    <>
      <path
        d={hourPath(hours, "disk", middle, scale.y)}
        pathLength={1}
        fill="none"
        stroke="var(--muted)"
        stroke-width="1.5"
        class={DRAW}
      />
      <path
        d={hourPath(hours, "cpu", middle, scale.y)}
        pathLength={1}
        fill="none"
        stroke="var(--accent)"
        stroke-width="2"
        class={DRAW}
      />
    </>
  );
}

function Bars({ hours, scale }: { hours: HourUse[]; scale: Scale }) {
  return (
    <g class="aa-rs-bars tw:fill-accent">
      {hours.map((hour, index) => {
        if (!hour.rpu_hours) return null;
        const y = scale.y(hour.rpu_hours);
        return (
          <rect
            key={hour.time}
            x={scale.x(index) + (scale.step * BAR_GAP) / 2}
            width={scale.step * (1 - BAR_GAP)}
            y={y}
            height={scale.y(0) - y}
          />
        );
      })}
    </g>
  );
}

/** Filled where someone was connected, empty in the hours nobody was. */
function UseStrip({ hours, scale }: { hours: HourUse[]; scale: Scale }) {
  if (!hours.some((hour) => wasUsed(hour) !== null)) return null;
  const width = scale.step * hours.length;
  return (
    <g class="aa-rs-strip">
      <rect class="tw:fill-line-2" x={LEFT} y={STRIP_Y} width={width} height={STRIP_HEIGHT} rx="2" />
      {idleStretches(hours).map((stretch) => (
        <rect
          key={stretch.from}
          class="aa-rs-idle tw:fill-surface tw:stroke-line-2"
          x={scale.x(stretch.from)}
          y={STRIP_Y}
          width={scale.step * (stretch.to - stretch.from)}
          height={STRIP_HEIGHT}
        />
      ))}
    </g>
  );
}

function connectedWords(hour: HourUse): string {
  const used = wasUsed(hour);
  if (used === null) return "";
  if (!used) return "Nobody was connected";
  return `${hour.connections} connection${hour.connections === 1 ? "" : "s"} at most`;
}

function Pointed({ hour, x, onServerless }: { hour: HourUse; x: number; onServerless: boolean }) {
  const worked = onServerless
    ? `${rpuWords(hour.rpu_hours ?? 0)} RPU-hours used`
    : `CPU ${percentWords(hour.cpu)}, disk ${percentWords(hour.disk)}`;
  return (
    <div class={TIP} style={{ left: `${x}px` }}>
      <strong>{momentWords(hour.time)}</strong>
      <span class="tw:block">{worked}</span>
      <span class="tw:block">{connectedWords(hour)}</span>
    </div>
  );
}

function chartLabel(page: WarehousePage): string {
  const { cpu_peak: cpu, disk, rpu_hours: used } = page.numbers;
  if (isServerless(page.warehouse.ref)) return `${rpuWords(used ?? 0)} RPU-hours used ${inDays(page)}`;
  return `CPU reached ${percentWords(cpu)} in its busiest hour, and its disk is ${percentWords(disk)} full`;
}

function Plot({ page, width }: { page: WarehousePage; width: number }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const { hours } = page;
  const onServerless = isServerless(page.warehouse.ref);
  const top = onServerless ? rpuTop(hours) : FULL;
  const span = width - LEFT - RIGHT;
  const step = span / hours.length;
  const scale: Scale = {
    width,
    step,
    x: (index) => LEFT + index * step,
    y: (value) => TOP + (1 - value / top) * (HEIGHT - TOP - BOTTOM),
  };
  const hour = pointed === null ? undefined : hours[pointed];
  const pointAt = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = Math.floor((event.clientX - box.left - LEFT) / step);
    setPointed(Math.min(Math.max(place, 0), hours.length - 1));
  };
  const pointedX = pointed === null ? 0 : scale.x(pointed) + step / 2;
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={chartLabel(page)}
        onPointerMove={pointAt}
        onPointerLeave={() => setPointed(null)}
      >
        <Axis scale={scale} hours={hours} top={top} unit={onServerless ? "" : "%"} />
        {onServerless ? <Bars hours={hours} scale={scale} /> : <Lines hours={hours} scale={scale} />}
        <UseStrip hours={hours} scale={scale} />
        {hour ? (
          <line class="tw:stroke-line-2" x1={pointedX} x2={pointedX} y1={TOP} y2={STRIP_Y + STRIP_HEIGHT} />
        ) : null}
      </svg>
      {hour ? <Pointed hour={hour} x={pointedX} onServerless={onServerless} /> : null}
    </>
  );
}

function Keys({ onServerless }: { onServerless: boolean }) {
  const marks = onServerless
    ? [["var(--accent)", "RPU-hours, what it bills"]]
    : [
        ["var(--accent)", "CPU"],
        ["var(--muted)", "Disk"],
      ];
  return (
    <>
      {marks.map(([colour, words]) => (
        <span key={words} class={KEY}>
          <i style={{ background: colour }} />
          {words}
        </span>
      ))}
      <span class={KEY}>
        <i class="tw:h-2!" style={{ background: "var(--line-2)" }} />
        Someone connected
      </span>
    </>
  );
}

/** The chart, or why there's none. */
export function UseChart({ page }: { page: WarehousePage }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const days = `${daysWords(page)}`;
  return (
    <section class={`${OV_PANEL} aa-rs-use ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="How hard it worked">
      <div class={OV_PANEL_HEAD}>
        <h2>How hard it worked</h2>
        <span class="tw:flex tw:gap-4">
          <Keys onServerless={isServerless(page.warehouse.ref)} />
          <span>{`each hour, ${days}`}</span>
        </span>
      </div>
      {page.hours.length > 1 ? (
        <div ref={box} class="tw:relative tw:mt-2">
          {width > 0 ? <Plot page={page} width={width} /> : <div style={{ height: `${HEIGHT}px` }} />}
        </div>
      ) : (
        <p class={QUIET}>CloudWatch has no numbers for it: a paused cluster has none.</p>
      )}
    </section>
  );
}

/**
 * What a database could run out of, in one panel: every limit on the left with its week as a small line, and the picked
 * one (look=) hour by hour on the right. The drum beside the chart shares its scale: its rim is the most the database may
 * use, its level how much it does, and that level runs on across the hours. A disk that fills is drawn on to the day it's
 * full. The events that matter are marked on the same clock.
 */

import { useState } from "preact/hooks";
import type { DatabasePage, Limit } from "../../api/rds";
import { dayArgs, daysWords, lastDays } from "../../lib/dayWindow";
import { dayTicks, momentWords } from "../../lib/ecs";
import {
  amountWords,
  ceilingOf,
  DEFAULT_DAYS,
  databasePage,
  dayAfter,
  EVENTS_TAB,
  eventMarks,
  forecastHours,
  type Line,
  limitStory,
  limitsInOrder,
  linePath,
  linesOf,
  peakOf,
} from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { OV_ENTER, OV_PANEL, QUIET } from "../look";
import { useWidth } from "../useWidth";
import { Drum } from "./Tank";

const HEIGHT = 300;
const DRUM = 84;
const LEFT = DRUM + 64;
const RIGHT = 14;
const TOP = 34;
const BOTTOM = 40;
const TICKS = 4;
const TICK_EVERY = 90;
const NEAR_EVENT = 2;
const NOW_ROOM = 44;
const SPARK = { width: 84, height: 26 };
const TIP = [
  "aa-ov-tip tw:absolute tw:top-6 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.78rem] tw:leading-[1.45] tw:max-w-[260px] tw:-translate-x-1/2 tw:shadow-[0_6px_20px_rgba(43,38,34,.18)]",
  "tw:[&_strong]:block",
].join(" ");
const WORDS = "tw:[&_text]:fill-muted tw:[&_text]:text-[11px]";
const DRAW = "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.1s_cubic-bezier(.2,.7,.2,1)_both]";
const PICK = [
  "aa-db-limit tw:grid tw:grid-cols-[minmax(0,1fr)_84px_3rem] tw:items-center tw:gap-3 tw:py-3 tw:px-4.5",
  "tw:text-ink! tw:no-underline tw:motion-safe:[transition:background-color_.15s] tw:hover:bg-paper",
  "tw:border-l-2 tw:border-transparent tw:[&.aa-on]:bg-paper tw:[&.aa-on]:border-l-accent",
].join(" ");
const COLOURS = [
  "var(--accent)",
  "var(--muted)",
  "color-mix(in srgb, var(--accent) 45%, var(--muted))",
  "var(--line-2)",
];

function colourOf(place: number): string {
  return COLOURS[Math.min(place, COLOURS.length - 1)] as string;
}

/** The limit's week as a small line, on the scale of the most it may use. */
function Spark({ line, ceiling, isOff }: { line: Line | undefined; ceiling: number | null; isOff: boolean }) {
  if (!line || !ceiling) return <span />;
  const x = (index: number) => (index / (line.values.length - 1)) * SPARK.width;
  const y = (value: number) => SPARK.height - 1 - Math.min(value / ceiling, 1) * (SPARK.height - 2);
  return (
    <svg width={SPARK.width} height={SPARK.height} aria-hidden="true">
      <line x1={0} x2={SPARK.width} y1={1} y2={1} stroke="var(--line-2)" stroke-dasharray="2 3" />
      <path
        d={linePath(line.values, x, y)}
        fill="none"
        stroke={isOff ? "var(--bad)" : "var(--muted)"}
        stroke-width="1.5"
      />
    </svg>
  );
}

function Pick({ page, limit, isOn }: { page: DatabasePage; limit: Limit; isOn: boolean }) {
  const isOff = limit.tone !== "ok";
  const line = linesOf(page, limit.key).find(({ member }) => member.name === limit.member);
  return (
    <a
      class={`${PICK}${isOn ? " aa-on" : ""}`}
      href={databasePage(page.database.ref, "", { look: limit.key, ...dayArgs(page, DEFAULT_DAYS) })}
      aria-current={isOn ? "true" : undefined}
      title={page.members.length > 1 ? `${limit.member}: ${limit.says}` : limit.says}
    >
      <span class={`tw:text-[.88rem]${isOn || isOff ? " tw:font-semibold" : ""}`}>{limit.label}</span>
      <Spark line={line} ceiling={line ? ceilingOf(limit.key, page, line.member) : null} isOff={isOff} />
      <span
        class={`tw:text-right tw:text-[.95rem] tw:[font-variant-numeric:tabular-nums]${isOff ? " tw:text-bad tw:font-semibold" : ""}`}
      >
        {shareWords(limit.share)}
      </span>
    </a>
  );
}

interface PlotProps {
  page: DatabasePage;
  limit: Limit;
  lines: Line[];
  width: number;
}

/** Where hours and amounts go in the chart, the days a disk still has drawn after now. */
function scaleOf({ page, limit, lines, width }: PlotProps) {
  const hours = lines[0]?.member.hours ?? [];
  const ahead = forecastHours(limit);
  const most = Math.max(...lines.map(({ member }) => ceilingOf(limit.key, page, member) ?? 0), 1);
  const step = (width - LEFT - RIGHT) / (hours.length + ahead * (ahead ? 1.12 : 1));
  const x = (index: number) => LEFT + (index + 0.5) * step;
  const y = (value: number) => TOP + (1 - Math.min(value / most, 1)) * (HEIGHT - TOP - BOTTOM);
  return { hours, ahead, most, step, x, y };
}

type Scale = ReturnType<typeof scaleOf>;

/** The amounts, the days, and the zone from which it's a worry under the line of the most it may use. */
function Frame({ limit, scale, width }: { limit: Limit; scale: Scale; width: number }) {
  const { hours, ahead, most, x, y, step } = scale;
  const amounts = Array.from({ length: TICKS }, (_, place) => (most / TICKS) * place);
  const ticks = dayTicks(hours);
  const every = Math.max(1, Math.ceil(TICK_EVERY / (step * 24)));
  return (
    <g class={WORDS}>
      <rect
        x={LEFT}
        y={y(most)}
        width={width - LEFT - RIGHT}
        height={y(most * limit.warns_at) - y(most)}
        fill="var(--bad-soft)"
      />
      {amounts.map((value) => (
        <g key={value}>
          <line x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} stroke="var(--line)" />
          <text x={LEFT - 8} y={y(value) + 4} text-anchor="end">
            {amountWords(value, limit.key)}
          </text>
        </g>
      ))}
      <line x1={LEFT} x2={width - RIGHT} y1={y(most)} y2={y(most)} stroke="var(--bad)" stroke-width="1.5" />
      <text x={LEFT} y={y(most) - 8} class="tw:fill-bad!">
        {`The most it may use: ${limit.key === "connections" ? "about " : ""}${amountWords(most, limit.key)}`}
      </text>
      {ticks
        .filter((tick, place) => place % every === 0 && (!ahead || x(hours.length - 1) - x(tick.index) > NOW_ROOM))
        .map((tick) => (
          <text key={tick.index} x={x(tick.index)} y={HEIGHT - BOTTOM + 18} text-anchor="middle">
            {tick.label}
          </text>
        ))}
    </g>
  );
}

/** The days to come of a disk that fills: from its newest hour up to full, and the day that is. */
function Forecast({ page, limit, scale, last }: { page: DatabasePage; limit: Limit; scale: Scale; last: number }) {
  const { hours, ahead, most, x, y } = scale;
  const [now, end] = [hours.length - 1, hours.length - 1 + ahead];
  return (
    <g class={`aa-db-forecast ${WORDS}`}>
      <line x1={x(now)} x2={x(now)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="var(--line-2)" />
      <text x={x(now)} y={HEIGHT - BOTTOM + 18} text-anchor="middle" class="tw:fill-ink!">
        Now
      </text>
      <path
        d={`M${x(now)},${y(last)} L${x(end)},${y(most)} L${x(end)},${y(0)} L${x(now)},${y(0)} Z`}
        fill="color-mix(in srgb, var(--bad) 7%, transparent)"
      />
      <line
        x1={x(now)}
        y1={y(last)}
        x2={x(end)}
        y2={y(most)}
        stroke="var(--bad)"
        stroke-width="2"
        stroke-dasharray="5 5"
      />
      <line x1={x(end)} x2={x(end)} y1={y(most)} y2={HEIGHT - BOTTOM} stroke="var(--bad)" stroke-dasharray="2 4" />
      <circle cx={x(end)} cy={y(most)} r={5} fill="var(--bad)" stroke="var(--surface)" stroke-width="2" />
      <text x={x(end)} y={HEIGHT - BOTTOM + 18} text-anchor="middle" class="tw:fill-bad! tw:font-semibold">
        {`Full, ${dayAfter(page.read_at, limit.days ?? 0).split(", ")[1]}`}
      </text>
    </g>
  );
}

/** The busiest hour, marked where the drum's level meets the line. */
function Peak({ limit, lines, scale }: { limit: Limit; lines: Line[]; scale: Scale }) {
  const peak = peakOf(lines);
  if (!peak) return null;
  return (
    <circle
      cx={scale.x(peak.index)}
      cy={scale.y(peak.value)}
      r={4.5}
      fill={limit.tone === "ok" ? "var(--accent)" : "var(--bad)"}
      stroke="var(--surface)"
      stroke-width="2"
    />
  );
}

/** What the limit's numbers are, whose they are in a cluster, and when it was busiest. */
function detailWords(page: DatabasePage, limit: Limit, lines: Line[]): string {
  const peak = forecastHours(limit) ? null : peakOf(lines);
  const hour = peak && lines[0]?.member.hours[peak.index];
  const whose = page.members.length > 1 ? `${limit.member}, ` : "";
  return `${limit.label}: ${whose}${limit.says}${hour ? `. Highest on ${momentWords(hour.time)}` : ""}`;
}

function areaUnder(line: Line, scale: Scale): string {
  const known = line.values.flatMap((value, index) => (value === null ? [] : [{ value, index }]));
  const [first, last] = [known[0], known.at(-1)];
  if (!first || !last) return "";
  const along = known.map(({ value, index }) => `L${scale.x(index)},${scale.y(value)}`).join("");
  return `M${scale.x(first.index)},${scale.y(0)}${along}L${scale.x(last.index)},${scale.y(0)}Z`;
}

function Plot(props: PlotProps) {
  const { page, limit, lines, width } = props;
  const [pointed, setPointed] = useState<number | null>(null);
  const scale = scaleOf(props);
  const { hours, ahead, most, step, x, y } = scale;
  const isOff = limit.tone !== "ok";
  const level = y(limit.share * most);
  const last = lines[0]?.values.findLast((value) => value !== null) ?? null;
  const marks = eventMarks(page.events, hours);
  const pointAt = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = Math.floor((event.clientX - box.left - LEFT) / step);
    setPointed(place >= 0 && place < hours.length ? place : null);
  };
  const near = pointed === null ? [] : marks.filter((mark) => Math.abs(mark.index - pointed) <= NEAR_EVENT);
  const hour = pointed === null ? undefined : hours[pointed];
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={`${limit.label}, each hour over ${daysWords(page)}: ${limit.says}`}
        onPointerMove={pointAt}
        onPointerLeave={() => setPointed(null)}
      >
        <Frame limit={limit} scale={scale} width={width} />
        <Drum
          key={limit.key}
          x={2}
          top={y(most)}
          width={DRUM - 8}
          height={y(0) - y(most)}
          share={limit.share}
          isOff={isOff}
        />
        <text
          x={2 + (DRUM - 8) / 2}
          y={(level + y(0)) / 2 + 12}
          text-anchor="middle"
          class="tw:text-[1.05rem] tw:font-semibold tw:fill-ink"
        >
          {shareWords(limit.share)}
        </text>
        <line
          x1={DRUM - 6}
          x2={ahead ? x(hours.length - 1) : width - RIGHT}
          y1={level}
          y2={level}
          stroke={isOff ? "var(--bad)" : "var(--accent)"}
          stroke-dasharray="1 5"
          stroke-linecap="round"
          stroke-width="1.5"
        />
        {lines[0] ? (
          <path d={areaUnder(lines[0], scale)} fill="color-mix(in srgb, var(--accent) 11%, transparent)" />
        ) : null}
        {ahead && last !== null ? <Forecast page={page} limit={limit} scale={scale} last={last} /> : null}
        {lines.map(({ member, values }, place) => (
          <path
            key={`${limit.key}-${member.name}`}
            d={linePath(values, x, y)}
            pathLength={1}
            fill="none"
            stroke={colourOf(place)}
            stroke-width="2"
            class={DRAW}
          />
        ))}
        {ahead ? null : <Peak limit={limit} lines={lines} scale={scale} />}
        {marks.map(({ index, event }) => (
          <g key={`${event.time}${event.message}`} class="aa-db-mark">
            <line
              x1={x(index)}
              x2={x(index)}
              y1={TOP}
              y2={HEIGHT - BOTTOM}
              stroke="var(--warn)"
              stroke-dasharray="2 3"
            />
            <circle cx={x(index)} cy={y(0)} r={4} fill="var(--warn)" stroke="var(--surface)" stroke-width="2" />
          </g>
        ))}
        {pointed === null ? null : (
          <line
            stroke="var(--ink)"
            stroke-opacity=".35"
            x1={x(pointed)}
            x2={x(pointed)}
            y1={TOP}
            y2={HEIGHT - BOTTOM}
          />
        )}
      </svg>
      {hour && pointed !== null ? (
        <div class={TIP} style={{ left: `${x(pointed)}px` }}>
          <strong>{momentWords(hour.time)}</strong>
          {lines.map(({ member, values }) => (
            <span key={member.name} class="tw:block tw:whitespace-nowrap">
              {`${lines.length > 1 ? `${member.name}: ` : ""}${amountWords(values[pointed] ?? null, limit.key)}`}
            </span>
          ))}
          {near.map(({ event }) => (
            <span key={event.message} class="tw:block tw:mt-1 tw:opacity-80">
              {event.message}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}

function Legend({ page, lines, hasMarks }: { page: DatabasePage; lines: Line[]; hasMarks: boolean }) {
  return (
    <p class="tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:mt-1 tw:mb-0 tw:text-[.78rem] tw:text-muted">
      {lines.length > 1
        ? lines.map(({ member }, place) => (
            <span key={member.name} class="tw:inline-flex tw:items-center tw:gap-1.5">
              <i class="tw:w-3.5 tw:h-[3px] tw:rounded-sm" style={{ background: colourOf(place) }} />
              {`${member.name}${member.is_writer ? " (writer)" : ""}`}
            </span>
          ))
        : null}
      {hasMarks ? (
        <a
          class="tw:inline-flex tw:items-center tw:gap-1.5"
          href={databasePage(page.database.ref, EVENTS_TAB, dayArgs(page, DEFAULT_DAYS))}
        >
          <i class="tw:w-2 tw:h-2 tw:rounded-full tw:bg-warn" />
          what RDS wrote about it
        </a>
      ) : null}
      <span class="tw:ml-auto">{`each hour, ${lastDays(page)}`}</span>
    </p>
  );
}

/** Every limit beside the picked one's chart, or why there's nothing to draw. */
export function LimitPanel({ page, shown }: { page: DatabasePage; shown: Limit | undefined }) {
  const [box, width] = useWidth<HTMLDivElement>();
  if (!shown) {
    const why = page.database.is_stopped ? "a stopped database has none" : "it may be new, or they couldn't be read";
    return <p class={QUIET}>{`CloudWatch has no numbers for it: ${why}.`}</p>;
  }
  const lines = linesOf(page, shown.key);
  return (
    <section
      class={`${OV_PANEL} aa-db-limits tw:grid tw:grid-cols-[272px_minmax(0,1fr)] tw:p-0! tw:overflow-hidden ${OV_ENTER}`}
      style={{ "--aa-step": 1 }}
      aria-label="What it could run out of"
    >
      <nav class="tw:flex tw:flex-col tw:py-3.5 tw:border-r tw:border-line" aria-label="Limits">
        <h2 class="tw:mt-0 tw:mb-2 tw:px-4.5 tw:text-[.95rem] tw:font-semibold">What could run out</h2>
        {limitsInOrder(page.limits).map((limit) => (
          <Pick key={limit.key} page={page} limit={limit} isOn={limit.key === shown.key} />
        ))}
        <p class="tw:mt-auto tw:mb-0 tw:pt-3 tw:px-4.5 tw:text-[.76rem] tw:leading-normal tw:text-muted">
          How much of each it uses when it's busiest, and its days against the most it may use.
        </p>
      </nav>
      <div class="aa-db-chart tw:py-3.5 tw:px-5 tw:min-w-0">
        <h3 class="tw:m-0 tw:text-[1.02rem] tw:font-semibold">{limitStory(shown, page.read_at)}</h3>
        <p class="tw:mt-0.5 tw:mb-2 tw:text-[.84rem] tw:text-muted">{detailWords(page, shown, lines)}</p>
        <div ref={box} class="tw:relative">
          {width > 0 ? (
            <Plot page={page} limit={shown} lines={lines} width={width} />
          ) : (
            <div style={{ height: `${HEIGHT}px` }} />
          )}
        </div>
        <Legend page={page} lines={lines} hasMarks={eventMarks(page.events, lines[0]?.member.hours ?? []).length > 0} />
      </div>
    </section>
  );
}

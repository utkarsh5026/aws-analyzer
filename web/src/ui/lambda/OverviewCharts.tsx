/**
 * The Overview's charts, drawn as SVG in the page (no chart library, so the first tab loads light): a sparkline for a
 * headline number, the share of calls that failed each day (the last change splitting the line, calls a day faint
 * behind it, a day's numbers on pointing at it), and each day's average and longest run against the timeout. Lines
 * draw themselves and bars grow when the page is drawn, unless the reader asked for reduced motion.
 */

import { useId, useState } from "preact/hooks";
import type { FunctionPage, LastChange } from "../../api/function";
import { runTime } from "../../lib/functionList";
import type { ChartDay } from "../../lib/overview";
import {
  axisTicks,
  changeIndex,
  hasFailures,
  niceTop,
  percentLabel,
  type RateDay,
  type RunDay,
  rateDays,
  runDays,
  runsOfDays,
  shortDate,
  smoothPath,
  spreadFlags,
} from "../../lib/overviewCharts";
import { dayOf } from "../../lib/timeWindow";
import { useWidth } from "../useWidth";

const PERCENT = 100;
const MS_PER_SECOND = 1000;
const NEAR_TIMEOUT = 0.9;
const FAR_UNDER = 0.5;
const CALLS_SHARE = 0.26;
const SPARK_HEIGHT = 26;
const RATE_HEIGHT = 210;
const RUN_HEIGHT = 118;
const TIP_HALF = 92;
const TIP_ABOVE = 74;
const X_LABELS = 4;

const DRAW = [
  "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.4s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[animation-delay:var(--aa-delay,.25s)]",
].join(" ");
const FADE = "tw:motion-safe:[animation:aa-fade-in_.8s_ease_both] tw:[animation-delay:var(--aa-delay,.9s)]";
const AXIS =
  "aa-ov-axis tw:[&_text]:fill-muted tw:[&_text]:text-[11px] tw:[&_line]:stroke-line tw:[&_line]:[stroke-dasharray:2_4]";
const TIP = [
  "aa-ov-tip tw:absolute tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.78rem] tw:leading-[1.45] tw:whitespace-nowrap tw:-translate-x-1/2",
  "tw:shadow-[0_6px_20px_rgba(43,38,34,.18)] tw:[&_strong]:block tw:[&_strong]:text-[.95rem]",
].join(" ");
const LEGEND = [
  "aa-ov-legend tw:flex tw:flex-wrap tw:gap-4 tw:mt-2 tw:text-[.78rem] tw:text-muted",
  "tw:[&_i]:inline-block tw:[&_i]:w-3.5 tw:[&_i]:h-[3px] tw:[&_i]:rounded-sm tw:[&_i]:mr-1.5 tw:[&_i]:align-[3px]",
].join(" ");
const BAR_GROW = [
  "tw:[transform-box:fill-box] tw:[transform-origin:bottom]",
  "tw:motion-safe:[animation:aa-grow-up_.7s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");

type Point = [number, number];

/** A small line of a number's days, under it in the strip. */
export function Sparkline({ values, tone = "" }: { values: number[]; tone?: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const fill = useId();
  const usable = values.length > 1 && width > 0;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const points: Point[] = values.map((value, index) => [
    (index * width) / Math.max(values.length - 1, 1),
    SPARK_HEIGHT - 2 - ((value - low) / (high - low || 1)) * (SPARK_HEIGHT - 4),
  ]);
  const colour = tone === "bad" ? "var(--bad)" : "var(--muted)";
  const line = smoothPath(points);
  return (
    <div ref={box} class="aa-ov-spark tw:h-[26px] tw:mt-1" aria-hidden="true">
      {usable ? (
        <svg width={width} height={SPARK_HEIGHT} class="tw:block tw:overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color={colour} stop-opacity={tone === "bad" ? 0.16 : 0.1} />
              <stop offset="1" stop-color={colour} stop-opacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} L${width},${SPARK_HEIGHT} L0,${SPARK_HEIGHT} Z`} fill={`url(#${fill})`} class={FADE} />
          <path
            d={line}
            pathLength={1}
            fill="none"
            stroke={colour}
            stroke-width="1.4"
            stroke-opacity={tone === "bad" ? 0.9 : 0.55}
            class={DRAW}
          />
        </svg>
      ) : null}
    </div>
  );
}

interface Frame {
  width: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  count: number;
}

function plotWidth(frame: Frame): number {
  return frame.width - frame.left - frame.right;
}

function plotHeight(frame: Frame, height: number): number {
  return height - frame.top - frame.bottom;
}

function dayX(frame: Frame, index: number): number {
  return frame.left + ((index + 0.5) * plotWidth(frame)) / frame.count;
}

function labelledDays(count: number): number[] {
  if (count < 2) return [0];
  const step = (count - 1) / X_LABELS;
  return Array.from({ length: X_LABELS + 1 }, (_, index) => Math.round(index * step));
}

function TipText({ day }: { day: RateDay }) {
  const deployed = day.deploys.length ? ` · ${day.deploys.join(", ")}` : "";
  const rate = day.rate === null ? "no calls" : `${day.rate.toFixed(1)}% failed`;
  return (
    <>
      {`${shortDate(day.day)}${deployed}`}
      <strong>{rate}</strong>
      {`${Math.round(day.failed).toLocaleString("en-US")} of ${Math.round(day.calls).toLocaleString("en-US")} calls`}
    </>
  );
}

function LevelLine({ from, to, y, colour, label, anchor }: LevelLineProps) {
  return (
    <g class={FADE} style={{ "--aa-delay": "1.5s" }}>
      <line x1={from} x2={to} y1={y} y2={y} stroke={colour} stroke-width="1.2" stroke-dasharray="4 4" />
      <text
        x={anchor === "start" ? from + 6 : from - 8}
        y={anchor === "start" ? y - 7 : y + 4}
        text-anchor={anchor}
        fill={colour}
        class="tw:text-[11.5px] tw:font-semibold"
      >
        {label}
      </text>
    </g>
  );
}

interface LevelLineProps {
  from: number;
  to: number;
  y: number;
  colour: string;
  label: string;
  anchor: "start" | "end";
}

function ChangeMarks({
  change,
  frame,
  cut,
  y,
}: {
  change: LastChange;
  frame: Frame;
  cut: number;
  y: (r: number) => number;
}) {
  const before = change.rate_before * PERCENT;
  const after = change.rate_after * PERCENT;
  const afterColour = change.worse ? "var(--bad)" : "var(--accent)";
  return (
    <>
      <LevelLine
        from={frame.left}
        to={cut - 6}
        y={y(before)}
        colour="var(--accent)"
        label={`${percentLabel(before)} before`}
        anchor="start"
      />
      <LevelLine
        from={cut - 8}
        to={frame.width - frame.right}
        y={y(after)}
        colour={afterColour}
        label={`${percentLabel(after)} since →`}
        anchor="end"
      />
    </>
  );
}

function Deploys({ days, frame, height }: { days: RateDay[]; frame: Frame; height: number }) {
  const bottom = height - frame.bottom;
  const flags = days.flatMap((day, index) => {
    if (!day.deploys.length) return [];
    const label = `${day.deploys.join(", ")} · ${shortDate(day.day)}`;
    const x = dayX(frame, index) - plotWidth(frame) / frame.count / 2;
    return [{ day: day.day, label, x, centre: x, width: label.length * 6.2 + 16 }];
  });
  const starts = spreadFlags(flags, frame.left, frame.width - frame.right);
  return (
    <g class={FADE} style={{ "--aa-delay": "1.2s" }}>
      {flags.map((flag, index) => {
        const flagX = starts[index] ?? flag.x;
        return (
          <g key={flag.day} class="aa-ov-deploy">
            <line x1={flag.x} x2={flag.x} y1={frame.top - 4} y2={bottom} stroke="var(--ink)" stroke-width="1.2" />
            <rect x={flagX} y={frame.top - 22} width={flag.width} height={18} rx={9} fill="var(--ink)" />
            <text
              x={flagX + flag.width / 2}
              y={frame.top - 9}
              text-anchor="middle"
              fill="var(--surface)"
              class="tw:text-[11px] tw:font-semibold"
            >
              {flag.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function linePieces(days: RateDay[], frame: Frame, y: (r: number) => number, split: number): LinePiece[] {
  const pieces: LinePiece[] = [];
  for (const run of runsOfDays(days.map((day) => day.rate))) {
    const points: Point[] = run.values.map((rate, offset) => [dayX(frame, run.start + offset), y(rate)]);
    const splitAt = split - run.start;
    if (split < 0 || splitAt <= 0 || splitAt >= points.length) {
      pieces.push({ points, isWorse: split >= 0 && splitAt <= 0 });
      continue;
    }
    pieces.push({ points: points.slice(0, splitAt), isWorse: false });
    pieces.push({ points: points.slice(splitAt - 1), isWorse: true });
  }
  return pieces;
}

interface LinePiece {
  points: Point[];
  isWorse: boolean;
}

function RateLines({ pieces, base, fills }: { pieces: LinePiece[]; base: number; fills: [string, string] }) {
  return (
    <>
      {pieces.map((piece, index) => {
        const line = smoothPath(piece.points);
        const first = piece.points[0];
        const last = piece.points.at(-1);
        if (!first || !last) return null;
        const colour = piece.isWorse ? "var(--bad)" : "var(--accent)";
        const delay = piece.isWorse ? "1.4s" : ".25s";
        if (piece.points.length === 1) {
          return <circle key={index} class={`aa-ov-rate-dot ${FADE}`} cx={last[0]} cy={last[1]} r={4} fill={colour} />;
        }
        return (
          <g key={index} class="aa-ov-rate-line">
            <path
              d={`${line} L${last[0]},${base} L${first[0]},${base} Z`}
              fill={`url(#${piece.isWorse ? fills[1] : fills[0]})`}
              class={FADE}
            />
            <path
              d={line}
              pathLength={1}
              fill="none"
              stroke={colour}
              stroke-width="2.2"
              stroke-linejoin="round"
              stroke-linecap="round"
              class={DRAW}
              style={{ "--aa-delay": delay }}
            />
          </g>
        );
      })}
    </>
  );
}

function rateFrame(width: number, count: number): Frame {
  return { width, left: 36, right: 10, top: 26, bottom: 22, count };
}

/** The share of calls that failed each day, with calls a day behind it, the last change marked, a day's numbers on
 * pointing at it. Without a failed call, it draws calls a day alone. */
export function RateChart({ page, days }: { page: Pick<FunctionPage, "change">; days: ChartDay[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);
  const fill = useId();
  const rated = rateDays(days);
  const today = dayOf(new Date());
  const failing = hasFailures(days);
  const frame = rateFrame(width, rated.length);
  const plotH = plotHeight(frame, RATE_HEIGHT);
  const largestRate = Math.max(0, ...rated.map((day) => day.rate ?? 0), (page.change?.rate_after ?? 0) * PERCENT);
  const busiest = Math.max(1, ...rated.map((day) => day.calls));
  const top = failing ? niceTop(largestRate) : niceTop(busiest);
  const y = (value: number) => frame.top + plotH - (value / top) * plotH;
  const base = frame.top + plotH;
  const split = page.change?.worse ? changeIndex(rated, page.change.changed) : -1;
  const cut = split >= 0 ? (dayX(frame, split - 1) + dayX(frame, split)) / 2 : -1;
  const callsShare = failing ? CALLS_SHARE : 1;
  const barWidth = Math.max(plotWidth(frame) / Math.max(rated.length, 1) - 3, 1);
  const point = (clientX: number) => {
    const bounds = box.current?.getBoundingClientRect();
    if (!bounds || !rated.length) return;
    const index = Math.floor(((clientX - bounds.left - frame.left) / plotWidth(frame)) * rated.length);
    setHovered(Math.max(0, Math.min(rated.length - 1, index)));
  };
  const hoveredDay = hovered === null ? null : rated[hovered];
  const tipX = hovered === null ? 0 : Math.min(Math.max(dayX(frame, hovered), TIP_HALF), width - TIP_HALF);
  const tipY = hoveredDay ? Math.max(-8, (failing ? y(hoveredDay.rate ?? 0) : base) - TIP_ABOVE) : 0;
  return (
    <div
      ref={box}
      class="aa-ov-chart tw:relative tw:mt-3 tw:[cursor:crosshair] tw:select-none"
      role="img"
      aria-label={failing ? "The share of calls that failed each day" : "Calls a day"}
      onPointerMove={(event) => point(event.clientX)}
      onPointerLeave={() => setHovered(null)}
    >
      {width ? (
        <svg width={width} height={RATE_HEIGHT} class="tw:block tw:overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`${fill}a`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="var(--accent)" stop-opacity=".22" />
              <stop offset="1" stop-color="var(--accent)" stop-opacity="0" />
            </linearGradient>
            <linearGradient id={`${fill}b`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="var(--bad)" stop-opacity=".25" />
              <stop offset="1" stop-color="var(--bad)" stop-opacity="0" />
            </linearGradient>
          </defs>
          <g class="aa-ov-calls">
            {rated.map((day, index) => {
              const height = (day.calls / busiest) * plotH * callsShare;
              const isHot = index === hovered;
              const colour = failing ? "var(--paper-2)" : "color-mix(in srgb, var(--accent) 50%, var(--paper-2))";
              return (
                <rect
                  key={day.day}
                  class={`aa-ov-bar ${BAR_GROW}`}
                  x={dayX(frame, index) - barWidth / 2}
                  y={base - height}
                  width={barWidth}
                  height={height}
                  rx={2}
                  fill={isHot ? "var(--line-2)" : colour}
                  style={{ animationDelay: `${index * 18}ms` }}
                />
              );
            })}
          </g>
          <g class={AXIS}>
            {axisTicks(top).map((tick) => (
              <g key={tick}>
                <line x1={frame.left} x2={width - frame.right} y1={y(tick)} y2={y(tick)} />
                <text x={frame.left - 8} y={y(tick) + 4} text-anchor="end">
                  {failing ? percentLabel(tick) : Math.round(tick).toLocaleString("en-US")}
                </text>
              </g>
            ))}
            {labelledDays(rated.length).map((index) => (
              <text key={index} x={dayX(frame, index)} y={RATE_HEIGHT - 4} text-anchor="middle">
                {rated[index]?.day === today ? "today" : shortDate(rated[index]?.day ?? "")}
              </text>
            ))}
          </g>
          {cut >= 0 ? (
            <rect
              x={cut}
              y={frame.top - 10}
              width={width - frame.right - cut}
              height={plotH + 10}
              fill="var(--bad)"
              fill-opacity=".06"
              class={FADE}
              style={{ "--aa-delay": "1.1s" }}
            />
          ) : null}
          {failing ? (
            <RateLines pieces={linePieces(rated, frame, y, split)} base={base} fills={[`${fill}a`, `${fill}b`]} />
          ) : null}
          {failing && page.change && cut >= 0 ? (
            <ChangeMarks change={page.change} frame={frame} cut={cut} y={y} />
          ) : null}
          <Deploys days={rated} frame={frame} height={RATE_HEIGHT} />
          {hoveredDay && hovered !== null ? (
            <g class="aa-ov-hover">
              <line
                x1={dayX(frame, hovered)}
                x2={dayX(frame, hovered)}
                y1={frame.top - 4}
                y2={base}
                stroke="var(--muted)"
              />
              {failing && hoveredDay.rate !== null ? (
                <circle
                  cx={dayX(frame, hovered)}
                  cy={y(hoveredDay.rate)}
                  r={4.5}
                  fill="var(--surface)"
                  stroke={split >= 0 && hovered >= split ? "var(--bad)" : "var(--accent)"}
                  stroke-width="2.2"
                />
              ) : null}
            </g>
          ) : null}
        </svg>
      ) : (
        <div style={{ height: `${RATE_HEIGHT}px` }} />
      )}
      {hoveredDay ? (
        <div class={TIP} style={{ left: `${tipX}px`, top: `${tipY}px` }}>
          <TipText day={hoveredDay} />
        </div>
      ) : null}
    </div>
  );
}

/** What the rate chart's lines and bars stand for. */
export function RateLegend({
  failing,
  failed = "failed, % of calls",
  source = "UTC days, from CloudWatch · point at a day for its numbers",
}: {
  failing: boolean;
  failed?: string;
  source?: string;
}) {
  return (
    <p class={LEGEND}>
      {failing ? (
        <span>
          <i class="tw:bg-accent" />
          {failed}
        </span>
      ) : null}
      <span>
        <i
          class="tw:[&]:h-2 tw:[&]:align-[0]"
          style={{ background: failing ? "var(--paper-2)" : "color-mix(in srgb, var(--accent) 50%, var(--paper-2))" }}
        />
        calls a day
      </span>
      <span class="tw:ml-auto">{source}</span>
    </p>
  );
}

function RunLabels({ page, frame }: { page: FunctionPage; frame: Frame }) {
  const metrics = page.metrics;
  if (!metrics?.invocations) return null;
  const average = metrics.duration_sum / metrics.invocations;
  return (
    <>
      <text x={frame.left} y={RUN_HEIGHT - 4} class="tw:fill-ink tw:text-[11px] tw:font-semibold">
        {`${runTime(average)} average`}
      </text>
      <text
        x={frame.width - frame.right}
        y={RUN_HEIGHT - 4}
        text-anchor="end"
        class={`tw:text-[11px] tw:font-semibold ${page.marks.near_timeout ? "tw:fill-warn" : "tw:fill-ink"}`}
      >
        {`${runTime(metrics.duration_max)} longest`}
      </text>
    </>
  );
}

/** The top of the run-time chart: the timeout when runs come near it, else a round number above the longest run. */
function runTop(runs: RunDay[], timeoutMs: number): number {
  const longest = Math.max(0, ...runs.map((run) => run.longest ?? 0));
  return longest >= FAR_UNDER * timeoutMs ? timeoutMs : niceTop(longest);
}

function runTopLabel(top: number, timeoutMs: number, timeout: number): string {
  return top >= timeoutMs ? `${timeout} s timeout` : `${runTime(top)} · the ${timeout} s timeout is far above`;
}

/** Each day's longest run as a bar and its average as a line, under the timeout drawn as a wall at the top (or, for
 * runs far under it, under a round number above them). */
export function RunTimeChart({ page, days }: { page: FunctionPage; days: ChartDay[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const runs = runDays(page, days);
  const timeoutMs = page.function.timeout * MS_PER_SECOND;
  const top = runTop(runs, timeoutMs);
  const reachesTimeout = top >= timeoutMs;
  const frame: Frame = { width, left: 0, right: 0, top: 18, bottom: 22, count: runs.length };
  const plotH = plotHeight(frame, RUN_HEIGHT);
  const base = frame.top + plotH;
  const y = (ms: number) => base - (Math.min(ms, top) / top) * plotH;
  const barWidth = Math.max(plotWidth(frame) / Math.max(runs.length, 1) - 2, 1);
  const averages = runsOfDays(runs.map((run) => run.average));
  const wallColour = reachesTimeout ? "var(--bad)" : "var(--line-2)";
  return (
    <div ref={box} class="aa-ov-runtime" role="img" aria-label="Each day's longest and average run against the timeout">
      {width ? (
        <svg width={width} height={RUN_HEIGHT} class="tw:block tw:overflow-visible" aria-hidden="true">
          {reachesTimeout ? (
            <rect
              x={0}
              y={frame.top}
              width={width}
              height={plotH * (1 - NEAR_TIMEOUT)}
              fill="var(--bad)"
              fill-opacity=".06"
            />
          ) : null}
          <line x1={0} x2={width} y1={frame.top} y2={frame.top} stroke={wallColour} stroke-width="1.5" />
          <text
            x={width}
            y={frame.top - 6}
            text-anchor="end"
            class={`tw:text-[11px] tw:font-semibold ${reachesTimeout ? "tw:fill-bad" : "tw:fill-muted"}`}
          >
            {runTopLabel(top, timeoutMs, page.function.timeout)}
          </text>
          {runs.map((run, index) => {
            if (run.longest === null) return null;
            const isNear = run.longest >= NEAR_TIMEOUT * timeoutMs;
            return (
              <rect
                key={run.day}
                class={`aa-ov-run-bar ${BAR_GROW}`}
                x={dayX(frame, index) - barWidth / 2}
                y={y(run.longest)}
                width={barWidth}
                height={base - y(run.longest)}
                rx={1.5}
                fill={isNear ? "var(--warn)" : "color-mix(in srgb, var(--accent) 45%, var(--paper-2))"}
                style={{ animationDelay: `${400 + index * 22}ms` }}
              >
                <title>{`${shortDate(run.day)}: longest ${runTime(run.longest)}, average ${runTime(run.average)}`}</title>
              </rect>
            );
          })}
          {averages.map((part) => (
            <path
              key={part.start}
              d={smoothPath(part.values.map((ms, offset) => [dayX(frame, part.start + offset), y(ms)]))}
              pathLength={1}
              fill="none"
              stroke="var(--ink)"
              stroke-width="1.6"
              class={DRAW}
              style={{ "--aa-delay": ".9s" }}
            />
          ))}
          <RunLabels page={page} frame={frame} />
        </svg>
      ) : (
        <div style={{ height: `${RUN_HEIGHT}px` }} />
      )}
    </div>
  );
}

/**
 * Every run of a job in the window as a bar, oldest first: as tall as it took long, red when it failed, hollow while it
 * goes, with a line across at how long one that works usually takes. Pointing at a bar says what happened, and a click
 * opens the run. With more runs than fit, a bar stands for a few neighbours, as tall and as bad as its worst.
 */

import { useState } from "preact/hooks";
import type { JobPage } from "../../api/glue";
import { momentWords } from "../../lib/ecs";
import { barsOf, dayMarks, type RunBar, runPage, timeTicks, tookTime } from "../../lib/glue";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { useWidth } from "../useWidth";

const HEIGHT = 200;
const LEFT = 58;
const RIGHT = 10;
const TOP = 14;
const BOTTOM = 22;
const LEAST_STEP = 5;
const WIDEST_BAR = 40;
const WIDEST_STEP = 120;
const LABEL_WIDTH = 60;
const TIP_HALF = 130;
const LEAST_BAR = 2;
const GROWS_FOR_MS = 400;
const TIP = [
  "aa-ov-tip tw:absolute tw:-top-2 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.78rem] tw:leading-[1.45] tw:whitespace-nowrap tw:-translate-x-1/2",
  "tw:shadow-[0_6px_20px_rgba(43,38,34,.18)] tw:[&_strong]:block tw:[&_span]:block",
].join(" ");
const AXIS =
  "tw:[&_text]:fill-muted tw:[&_text]:text-[11px] tw:[&_line]:stroke-line tw:[&_line]:[stroke-dasharray:2_4]";
const FILLS: Record<string, string> = {
  ok: "color-mix(in srgb, var(--ok) 55%, var(--paper-2))",
  bad: "var(--bad)",
  going: "transparent",
  idle: "var(--line-2)",
};
const KEY = "tw:inline-flex tw:items-center tw:gap-1.5 tw:[&_i]:w-2 tw:[&_i]:h-2.5 tw:[&_i]:rounded-[2px]";

function Pointed({ bar, x }: { bar: RunBar; x: number }) {
  const run = bar.runs.find((each) => each.tone === bar.tone) ?? bar.runs[0];
  if (!run) return null;
  return (
    <div class={TIP} style={{ left: `${x}px` }}>
      <strong>{run.started ? momentWords(run.started) : "Not started yet"}</strong>
      <span>{`${run.label}${run.tone === "going" ? " for" : " after"} ${tookTime(run.seconds)}`}</span>
      {run.why ? <span>{run.why}</span> : null}
      {bar.runs.length > 1 ? <span>{`one of ${bar.runs.length} runs in this bar`}</span> : null}
    </div>
  );
}

interface BarProps {
  job: string;
  bar: RunBar;
  delay: number;
  left: number;
  step: number;
  width: number;
  top: number;
  isDim: boolean;
}

/** A bar, a link to its run over the chart's whole height; the Runs tab has the same links for the keyboard. */
function Bar({ job, bar, delay, left, step, width, top, isDim }: BarProps) {
  const run = bar.runs.find((each) => each.tone === bar.tone);
  if (!run) return null;
  const base = HEIGHT - BOTTOM;
  const tall = Math.max(base - top, LEAST_BAR);
  return (
    <a href={runPage(job, run.id)} tabIndex={-1} aria-label={run.label}>
      <rect x={left} y={TOP} width={step} height={base - TOP} fill="transparent" />
      <rect
        class="aa-gl-bar tw:[transform-box:fill-box] tw:origin-bottom tw:motion-safe:[animation:aa-grow-up_.5s_cubic-bezier(.2,.7,.2,1)_both]"
        style={{ animationDelay: `${delay}ms` }}
        x={left + (step - width) / 2}
        y={base - tall}
        width={width}
        height={tall}
        rx="2"
        fill={FILLS[bar.tone] ?? "var(--line-2)"}
        stroke={bar.tone === "going" ? "var(--accent)" : "none"}
        stroke-width="1.5"
        opacity={isDim ? 0.55 : 1}
      />
    </a>
  );
}

function Plot({ page, width }: { page: JobPage; width: number }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const span = width - LEFT - RIGHT;
  const bars = barsOf(page.runs, Math.floor(span / LEAST_STEP));
  const step = Math.min(span / bars.length, WIDEST_STEP);
  const barWidth = Math.min(Math.max(step * 0.6, LEAST_BAR), WIDEST_BAR);
  const typical = page.numbers.typical_seconds;
  const ticks = timeTicks(Math.max(...bars.map((bar) => bar.seconds), typical ?? 0));
  const top = ticks.at(-1) ?? 1;
  const y = (seconds: number) => TOP + (1 - seconds / top) * (HEIGHT - TOP - BOTTOM);
  const middle = (index: number) => LEFT + (index + 0.5) * step;
  const barAt = (event: MouseEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const index = Math.floor((event.clientX - box.left - LEFT) / step);
    return index >= 0 && index < bars.length ? index : null;
  };
  const bar = pointed === null ? undefined : bars[pointed];
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={`${page.numbers.runs} runs, ${page.numbers.failed} failed, usually ${tookTime(typical)} each. The Runs tab lists them.`}
        onPointerMove={(event) => setPointed(barAt(event))}
        onPointerLeave={() => setPointed(null)}
      >
        <g class={AXIS}>
          {ticks.map((seconds) => (
            <g key={seconds}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(seconds)} y2={y(seconds)} />
              <text x={LEFT - 8} y={y(seconds) + 4} text-anchor="end">
                {seconds ? tookTime(seconds) : "0"}
              </text>
            </g>
          ))}
          {dayMarks(bars, Math.ceil(LABEL_WIDTH / step)).map((mark) => (
            <text key={mark.index} x={middle(mark.index) - barWidth / 2} y={HEIGHT - 6}>
              {mark.label}
            </text>
          ))}
        </g>
        {typical ? (
          <line
            x1={LEFT}
            x2={width - RIGHT}
            y1={y(typical)}
            y2={y(typical)}
            stroke="var(--ink)"
            stroke-opacity=".45"
            stroke-dasharray="5 4"
          />
        ) : null}
        {bars.map((each, index) => (
          <Bar
            key={each.runs[0]?.id ?? index}
            job={page.job.name}
            bar={each}
            delay={Math.round((index / bars.length) * GROWS_FOR_MS)}
            left={LEFT + index * step}
            step={step}
            width={barWidth}
            top={y(each.seconds)}
            isDim={pointed !== null && pointed !== index}
          />
        ))}
      </svg>
      {bar && pointed !== null ? (
        <Pointed bar={bar} x={Math.min(Math.max(middle(pointed), TIP_HALF), width - TIP_HALF)} />
      ) : null}
    </>
  );
}

/** The chart, or a line saying nothing ran. */
export function RunsChart({ page }: { page: JobPage }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { typical_seconds: typical } = page.numbers;
  return (
    <section class={`${OV_PANEL} aa-gl-runs ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Runs">
      <div class={OV_PANEL_HEAD}>
        <h2>How long each run took</h2>
        <span class="tw:flex tw:gap-4">
          <span class={KEY}>
            <i style={{ background: FILLS.ok }} />
            worked
          </span>
          <span class={KEY}>
            <i style={{ background: FILLS.bad }} />
            failed
          </span>
          {typical ? <span>{`dashed: the usual ${tookTime(typical)}`}</span> : null}
        </span>
      </div>
      {page.runs.length ? (
        <div ref={box} class="tw:relative tw:mt-2">
          {width > 0 ? <Plot page={page} width={width} /> : <div style={{ height: `${HEIGHT}px` }} />}
        </div>
      ) : (
        <p class={QUIET}>It didn't run in this window. Glue remembers a job's runs for 90 days.</p>
      )}
    </section>
  );
}

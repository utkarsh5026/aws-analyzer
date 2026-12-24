/**
 * An hour of one number, a bar a minute (its bad part in red) or a line, stretched to its lane. The minute pointed at
 * is the page's, so every plot shows the same one; a click picks it.
 */

import type { ComponentChildren } from "preact";
import { CLOCK_MINUTES } from "../../lib/watch";

const HEIGHT = 40;
const STEP = 10;
const BAR_WIDTH = 7;
const LEAST_BAR = 1.5;

const PLOT = [
  "aa-watch-plot tw:relative tw:cursor-crosshair tw:border-x tw:border-x-line tw:[&_svg]:absolute tw:[&_svg]:left-0",
  "tw:[&_svg]:top-2 tw:[&_svg]:w-full tw:[&_svg]:h-[calc(100%_-_8px)]",
  "tw:[&_.aa-good]:[fill:color-mix(in_srgb,var(--muted)_38%,transparent)] tw:[&_.aa-wrong]:[fill:var(--bad)]",
  "tw:[&_.aa-line]:[fill:none] tw:[&_.aa-line]:[stroke:var(--accent)] tw:[&_.aa-line]:[stroke-width:1.75]",
  "tw:[&_.aa-area]:[fill:color-mix(in_srgb,var(--accent)_13%,transparent)]",
].join(" ");
const CURSOR = [
  "aa-watch-cursor tw:absolute tw:inset-y-0 tw:pointer-events-none",
  "tw:bg-[color-mix(in_srgb,var(--accent)_24%,transparent)]",
].join(" ");

const BLANK = [
  "aa-watch-blank tw:absolute tw:inset-0 tw:grid tw:[place-items:center] tw:text-muted tw:text-[.78rem]",
  "tw:pointer-events-none",
].join(" ");

/** The minute pointed at (null for none), and who hears when it moves or one is clicked. */
export interface Pointing {
  minute: number | null;
  onPoint: (minute: number | null) => void;
  onPick: (minute: number) => void;
}

/** What a plot draws: a value a minute, and the bad part of each. */
export interface Drawn {
  shape: "bars" | "line";
  values: (number | null)[];
  bad: number[];
}

export function shareOf(minutes: number): string {
  return `${((minutes / CLOCK_MINUTES) * 100).toFixed(3)}%`;
}

function heightOf(value: number, top: number): number {
  return value > 0 ? Math.max(LEAST_BAR, (value / top) * HEIGHT) : 0;
}

function Bars({ drawn, top }: { drawn: Drawn; top: number }) {
  return (
    <>
      {drawn.values.map((value, place) => {
        const whole = heightOf(value ?? 0, top);
        const wrong = Math.min(whole, heightOf(drawn.bad[place] ?? 0, top));
        const x = place * STEP + (STEP - BAR_WIDTH) / 2;
        return (
          <g key={place}>
            <rect class="aa-good" x={x} y={HEIGHT - whole} width={BAR_WIDTH} height={whole - wrong} />
            <rect class="aa-wrong" x={x} y={HEIGHT - wrong} width={BAR_WIDTH} height={wrong} />
          </g>
        );
      })}
    </>
  );
}

function Line({ drawn, top }: { drawn: Drawn; top: number }) {
  const points = drawn.values
    .map((value, place) => ({ value, x: place * STEP + STEP / 2 }))
    .filter((point): point is { value: number; x: number } => point.value !== null)
    .map(({ value, x }) => `${x},${(HEIGHT - 1 - (value / top) * (HEIGHT - 2)).toFixed(1)}`);
  if (!points.length) return null;
  const from = points[0]?.split(",")[0];
  const to = points.at(-1)?.split(",")[0];
  return (
    <>
      <path class="aa-area" d={`M${from},${HEIGHT} L${points.join(" L")} L${to},${HEIGHT} Z`} />
      <polyline class="aa-line" points={points.join(" ")} vector-effect="non-scaling-stroke" />
    </>
  );
}

/** What an hour with nothing to draw says, '' for one that has something or wasn't read yet. */
function blankWords(values: (number | null)[]): string {
  if (!values.length || values.some((value) => value)) return "";
  return values.every((value) => value === null) ? "CloudWatch has nothing for this hour" : "None in the last hour";
}

function minuteUnder(event: MouseEvent): number {
  const box = (event.currentTarget as Element).getBoundingClientRect();
  const minute = Math.floor(((event.clientX - box.left) / box.width) * CLOCK_MINUTES);
  return Math.max(0, Math.min(CLOCK_MINUTES - 1, minute));
}

interface PlotProps {
  drawn: Drawn;
  label: string;
  pointing: Pointing;
  children?: ComponentChildren;
}

/** The plot. The keyboard picks a minute with the clock's slider above the lanes. */
export function Plot({ drawn, label, pointing, children }: PlotProps) {
  const top = Math.max(1, ...drawn.values.map((value) => value ?? 0));
  const { minute, onPoint, onPick } = pointing;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the clock's slider picks a minute with the keyboard
    <div
      class={PLOT}
      role="img"
      aria-label={`The last hour: ${label}`}
      onPointerMove={(event) => onPoint(minuteUnder(event))}
      onPointerLeave={() => onPoint(null)}
      onClick={(event) => onPick(minuteUnder(event))}
    >
      <svg viewBox={`0 0 ${CLOCK_MINUTES * STEP} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        {drawn.shape === "bars" ? <Bars drawn={drawn} top={top} /> : <Line drawn={drawn} top={top} />}
      </svg>
      <span class={BLANK}>{blankWords(drawn.values)}</span>
      {children}
      {minute === null ? null : <span class={CURSOR} style={{ left: shareOf(minute), width: shareOf(1) }} />}
    </div>
  );
}

/**
 * A tile's small chart: the last hour, a bar a minute (its bad part in red) or a line, drawn in SVG stretched to the
 * tile. Pointing at a minute says it in words under the chart, in place of what the chart counts.
 */

import { useState } from "preact/hooks";
import type { TileChart as Chart } from "../../api/watch";
import { minuteWords } from "../../lib/watch";

const HEIGHT = 40;
const STEP = 10;
const BAR_WIDTH = 7;
const LEAST_BAR = 1.5;

const PLOT = [
  "aa-watch-plot tw:block tw:w-full tw:h-11 tw:[.aa-is-bad_&]:h-22 tw:border-b tw:border-b-line",
  "tw:[&_.aa-good]:[fill:color-mix(in_srgb,var(--muted)_42%,transparent)] tw:[&_.aa-wrong]:[fill:var(--bad)]",
  "tw:[&_.aa-line]:[fill:none] tw:[&_.aa-line]:[stroke:var(--accent)] tw:[&_.aa-line]:[stroke-width:1.75]",
  "tw:[&_.aa-area]:[fill:color-mix(in_srgb,var(--accent)_12%,transparent)]",
  "tw:[&_.aa-cursor]:[fill:color-mix(in_srgb,var(--ink)_9%,transparent)]",
].join(" ");
const CAPTION = "aa-watch-caption tw:flex tw:justify-between tw:gap-3 tw:mt-1 tw:text-muted tw:text-[.75rem]";

function heightOf(value: number, top: number): number {
  return value > 0 ? Math.max(LEAST_BAR, (value / top) * HEIGHT) : 0;
}

function Bars({ chart, top }: { chart: Chart; top: number }) {
  return (
    <>
      {chart.values.map((value, place) => {
        const whole = heightOf(value ?? 0, top);
        const wrong = Math.min(whole, heightOf(chart.bad[place] ?? 0, top));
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

function Line({ chart, top }: { chart: Chart; top: number }) {
  const points = chart.values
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

/** The chart, and what it counts under it. */
export function TileChart({ chart }: { chart: Chart }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const count = chart.values.length;
  const top = Math.max(1, ...chart.values.map((value) => value ?? 0));
  const point = (event: PointerEvent) => {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const place = Math.floor(((event.clientX - box.left) / box.width) * count);
    setPointed(Math.max(0, Math.min(count - 1, place)));
  };
  return (
    <div class="aa-watch-chart tw:min-w-0">
      <svg
        class={PLOT}
        viewBox={`0 0 ${count * STEP} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`The last hour: ${chart.label}`}
        onPointerMove={point}
        onPointerLeave={() => setPointed(null)}
      >
        {pointed === null ? null : <rect class="aa-cursor" x={pointed * STEP} y={0} width={STEP} height={HEIGHT} />}
        {chart.shape === "bars" ? <Bars chart={chart} top={top} /> : <Line chart={chart} top={top} />}
      </svg>
      <p class={`${CAPTION} tw:mb-0`}>
        <span>{pointed === null ? chart.label : minuteWords(chart, pointed)}</span>
        <span class="tw:whitespace-nowrap">last hour</span>
      </p>
    </div>
  );
}

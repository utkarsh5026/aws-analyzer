/**
 * Numbers nobody reads one by one: a long list (an embedding, a signal) as a line with its range, and a grid of them as
 * one picture, from its lowest (light) to its highest (dark).
 */

import { useEffect, useMemo, useRef } from "preact/hooks";
import { numbersPath, rangeOf } from "../../lib/payload/shape";

const WIDTH = 520;
const HEIGHT = 44;
const STARTS_WITH = 5;
const ROUNDED = 5;
const NOTE = "tw:m-0 tw:mt-1 tw:font-sans tw:text-[.82rem] tw:text-muted";
const LIGHT = [232, 240, 236];
const DARK = [16, 72, 60];
const CHANNELS = 4;
const OPAQUE = 255;

function short(value: number): number {
  return Number(value.toFixed(ROUNDED));
}

export function NumberLine({ numbers }: { numbers: number[] }) {
  const path = useMemo(() => numbersPath(numbers, WIDTH, HEIGHT), [numbers]);
  const { lowest, highest, average } = useMemo(() => rangeOf(numbers), [numbers]);
  return (
    <div class="aa-pl-numbers tw:py-1">
      <svg
        class="tw:block tw:h-[46px] tw:w-[min(100%,620px)]"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${numbers.length.toLocaleString("en-US")} numbers in order`}
      >
        <path d={path} class="tw:fill-none tw:stroke-[var(--code-number)]" vector-effect="non-scaling-stroke" />
      </svg>
      <p class={NOTE}>
        {`From ${lowest} to ${highest}, average ${short(average)}. Starts ${numbers.slice(0, STARTS_WITH).join(", ")}…`}
      </p>
    </div>
  );
}

/** Paints each number as one pixel. */
function paint(canvas: HTMLCanvasElement, grid: number[][]): void {
  const context = canvas.getContext("2d");
  const width = grid[0]?.length ?? 0;
  if (!context || !width) return;
  const image = context.createImageData(width, grid.length);
  const { lowest, highest } = rangeOf(grid.flat());
  grid.flat().forEach((value, at) => {
    const share = (value - lowest) / (highest - lowest || 1);
    const colour = LIGHT.map((light, channel) => light + ((DARK[channel] as number) - light) * share);
    image.data.set([...colour, OPAQUE], at * CHANNELS);
  });
  context.putImageData(image, 0, 0);
}

export function NumberGrid({ grid }: { grid: number[][] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { lowest, highest } = useMemo(() => rangeOf(grid.flat()), [grid]);
  useEffect(() => {
    if (canvas.current) paint(canvas.current, grid);
  }, [grid]);
  return (
    <div class="aa-pl-grid tw:py-1">
      <canvas
        ref={canvas}
        width={grid[0]?.length}
        height={grid.length}
        class="tw:block tw:w-[min(100%,360px)] tw:border tw:border-line tw:[image-rendering:pixelated]"
        role="img"
        aria-label="The grid as a picture"
      />
      <p class={NOTE}>{`${grid.length} × ${grid[0]?.length} numbers, from ${lowest} (light) to ${highest} (dark).`}</p>
    </div>
  );
}

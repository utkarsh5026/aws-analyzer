/** When the lines found were written: a bar per slice of the window, its errors in red; a click shows that slice. */

import type { LineBucket } from "../../api/logs";
import { lineTime, type Narrowed } from "../../lib/logsPage";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";

const BARS = "aa-lg-bars tw:flex tw:items-stretch tw:gap-[3px] tw:h-[92px]";
const BAR = [
  "aa-lg-bar tw:flex tw:flex-1 tw:flex-col tw:justify-end tw:min-w-0 tw:p-0 tw:border-0 tw:[background:none]",
  "tw:rounded-[2px] tw:cursor-pointer tw:hover:bg-paper-2 tw:disabled:cursor-default tw:[&.aa-off]:opacity-35",
].join(" ");
const PART = "tw:block tw:w-full tw:first:rounded-t-[2px]";
const LEAST_HEIGHT = 3;

function barTitle(bucket: LineBucket, now: Date): string {
  const errors = bucket.errors ? `, ${bucket.errors.toLocaleString("en-US")} errors` : "";
  const when = `${lineTime(bucket.start, now)} to ${lineTime(bucket.end, now)}`;
  return `${when}: ${bucket.lines.toLocaleString("en-US")} lines${errors}`;
}

/** A part's height as a share of the tallest bar, never too thin to see. */
function heightOf(amount: number, tallest: number): string {
  if (!amount) return "0";
  return `${Math.max(LEAST_HEIGHT, (amount / tallest) * 100)}%`;
}

interface HistogramProps {
  buckets: LineBucket[];
  slice: Narrowed["slice"];
  onSlice: (slice: Narrowed["slice"]) => void;
}

export function Histogram({ buckets, slice, onSlice }: HistogramProps) {
  const now = new Date();
  const tallest = Math.max(1, ...buckets.map((bucket) => bucket.lines));
  const first = buckets[0];
  const last = buckets[buckets.length - 1];
  if (!first || !last) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="When the lines were written">
      <div class={OV_PANEL_HEAD}>
        <h2>When they were written</h2>
        <span>errors in red; click a bar to see its lines</span>
      </div>
      <div class={BARS}>
        {buckets.map((bucket) => {
          const isPicked = slice?.start === bucket.start;
          return (
            <button
              key={bucket.start}
              type="button"
              class={`${BAR}${slice && !isPicked ? " aa-off" : ""}`}
              disabled={!bucket.lines}
              aria-pressed={isPicked}
              aria-label={barTitle(bucket, now)}
              title={barTitle(bucket, now)}
              onClick={() => onSlice(isPicked ? null : { start: bucket.start, end: bucket.end })}
            >
              <span class={`${PART} tw:bg-bad`} style={{ height: heightOf(bucket.errors, tallest) }} />
              <span
                class={`${PART} tw:bg-[color-mix(in_srgb,var(--accent)_42%,var(--paper-2))]`}
                style={{ height: heightOf(bucket.lines - bucket.errors, tallest) }}
              />
            </button>
          );
        })}
      </div>
      <div class="tw:flex tw:justify-between tw:mt-1.5 tw:text-muted tw:text-[.74rem] tw:font-mono">
        <span>{lineTime(first.start, now)}</span>
        <span>{lineTime(last.end, now)}</span>
      </div>
    </section>
  );
}

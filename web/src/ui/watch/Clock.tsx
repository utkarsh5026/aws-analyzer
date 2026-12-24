/** The clock over the lanes: its quarters of an hour, the minute pointed at, and a slider that picks one by keyboard. */

import { CLOCK_MINUTES, clockAt, clockTicks, momentOf } from "../../lib/watch";
import { LANE_COLUMNS } from "./look";
import { shareOf } from "./Plot";

const CLOCK = `aa-watch-clock ${LANE_COLUMNS} tw:bg-paper tw:text-muted tw:text-[.76rem] tw:rounded-t-xl`;
const SLIDER = [
  "aa-watch-slider tw:absolute tw:inset-0 tw:w-full tw:h-full tw:m-0 tw:opacity-0 tw:cursor-crosshair",
  "tw:focus-visible:opacity-100 tw:[accent-color:var(--accent)]",
].join(" ");
const EDGE_MINUTES = 2;

interface ClockProps {
  clock: string;
  minute: number | null;
  onPick: (minute: number) => void;
}

export function Clock({ clock, minute, onPick }: ClockProps) {
  const ticks = clockTicks(clock).filter(
    (tick) => tick.minute >= EDGE_MINUTES && tick.minute < CLOCK_MINUTES - EDGE_MINUTES,
  );
  const shown = minute === null ? "" : clockAt(momentOf(clock, minute));
  return (
    <div class={CLOCK}>
      <span class="tw:py-2 tw:px-3.5">The last hour, on one clock</span>
      <div class="tw:relative">
        {ticks.map((tick) => (
          <span
            key={tick.minute}
            class="tw:absolute tw:top-2 tw:[translate:-50%_0]"
            style={{ left: shareOf(tick.minute) }}
          >
            {tick.label}
          </span>
        ))}
        <input
          type="range"
          class={SLIDER}
          min={0}
          max={CLOCK_MINUTES - 1}
          value={minute ?? CLOCK_MINUTES - 1}
          aria-label="Pick a minute, to see every number and log line of it"
          aria-valuetext={shown || "now"}
          onInput={(event) => onPick(Number(event.currentTarget.value))}
        />
      </div>
      <span class="aa-watch-at tw:py-2 tw:px-3">{shown ? `At ${shown}` : "Point at a minute"}</span>
    </div>
  );
}

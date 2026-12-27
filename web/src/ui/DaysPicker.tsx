/**
 * The time picker over a page that reads its numbers a day at a time, and the line under it when the days picked are
 * over. The window goes into the address (since=, until=) in place of the one that was there, and what else the
 * address keeps stays.
 */

import { type DayLimits, type DayWindow, dayArgs, dayWindowOf, isOver, lastDays, pickedWindow } from "../lib/dayWindow";
import { TimePicker } from "./TimePicker";

export interface DaysPickerProps {
  id: string;
  /** The days the page reads now. */
  days: DayWindow;
  limits: DayLimits;
  /** Where the page is with its window written as `args`. */
  hrefFor: (args: Record<string, string>) => string;
  disabled?: boolean | undefined;
}

/** Picks a page's days, and opens the page on them. */
export function DaysPicker({ id, days, limits, hrefFor, disabled }: DaysPickerProps) {
  return (
    <TimePicker
      id={id}
      value={pickedWindow(days)}
      limits={limits}
      disabled={disabled}
      onPick={(window) => {
        location.hash = hrefFor(dayArgs(dayWindowOf(window, limits), limits.usualDays));
      }}
    />
  );
}

/** Says that a window that's over is about then, while everything that isn't a number is as it is now. */
export function PastDays({ days, now = "Settings" }: { days: DayWindow; now?: string }) {
  if (!isOver(days)) return null;
  return (
    <p class="aa-past-days tw:mt-0 tw:mx-0 tw:mb-3 tw:text-muted tw:text-[.84rem]" role="note">
      {`The numbers are for ${lastDays(days)}. ${now} are as they are now.`}
    </p>
  );
}

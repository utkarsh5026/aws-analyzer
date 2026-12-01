/**
 * The page's one time picker: a button saying what a tab reads ("Last 7 days", "Nov 25 00:00 → now · UTC") that
 * opens a panel of quick picks beside a calendar. A quick pick applies at once; on the calendar, "One range" takes
 * two clicks (its first and last day) and "Separate days" ticks days one by one (where the tab can read them, with
 * `allowDays`); a box understands what's typed ("7d", "yesterday", "nov 3 to nov 9", "nov 9, nov 27"). Apply or
 * Enter reads it, Esc or a click outside leaves it as it was. Days the tab knows something about (`marks`: deploys)
 * are underlined. Every day is a UTC day. Below 680px the panel opens as a sheet from the bottom of the screen.
 */

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  clickRange,
  type DayCell,
  dayWords,
  describeWindow,
  MOST_DAYS,
  type Month,
  monthCells,
  monthOfWindow,
  monthTitle,
  PRESETS,
  presetOf,
  readingSentence,
  sameWindow,
  stepMonth,
  type TimeWindow,
  toggleDay,
  understand,
} from "../lib/timeWindow";
import { Icon } from "./Icon";
import { useOutsideClick } from "./RegionPicker";

const ESCAPE = "Escape";
const ENTER = "Enter";
const DEFAULT_RANGE = "24h";
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** A day the calendar underlines, and why ('v7 deployed'). */
export interface DayMark {
  day: string;
  label: string;
}

export interface TimePickerProps {
  /** Its ids start with `id`. */
  id: string;
  /** What the tab reads now. */
  value: TimeWindow;
  /** Called with the window picked, only when it differs from `value`. */
  onPick: (window: TimeWindow) => void;
  /** Whether the tab can read separate days. */
  allowDays?: boolean;
  /** Days to underline on the calendar. */
  marks?: DayMark[] | undefined;
  disabled?: boolean | undefined;
}

type Mode = "range" | "days";

interface Draft {
  window: TimeWindow;
  mode: Mode;
  pending: string | null;
  month: Month;
  typed: string;
  said: string;
  saidOk: boolean;
  full: boolean;
}

function startingDraft(value: TimeWindow, now: Date): Draft {
  return {
    window: value,
    mode: value.kind === "days" ? "days" : "range",
    pending: null,
    month: monthOfWindow(value, now),
    typed: "",
    said: "",
    saidOk: true,
    full: false,
  };
}

function cellClass(cell: DayCell, marked: boolean): string {
  const names = ["aa-tp-day"];
  if (!cell.inMonth) names.push("aa-tp-other");
  if (cell.isToday) names.push("aa-tp-today");
  if (cell.mark) names.push(`aa-tp-${cell.mark}`);
  if (cell.mark === "inside" && cell.rowStart) names.push("aa-tp-row-start");
  if (cell.mark === "inside" && cell.rowEnd) names.push("aa-tp-row-end");
  if (marked) names.push("aa-tp-marked");
  return names.join(" ");
}

function cellName(cell: DayCell, now: Date, why: string): string {
  const parts = [dayWords(cell.day, now)];
  if (cell.isToday) parts.push("today");
  if (why) parts.push(why);
  return parts.join(", ");
}

interface CalendarProps {
  draft: Draft;
  now: Date;
  marks: Map<string, string>;
  onDay: (day: string) => void;
  onMonth: (step: number) => void;
}

function Calendar({ draft, now, marks, onDay, onMonth }: CalendarProps) {
  const cells = monthCells(draft.month, draft.window, draft.pending, now);
  const isThisMonth = draft.month.year === now.getUTCFullYear() && draft.month.month === now.getUTCMonth();
  return (
    <div class="aa-tp-calendar">
      <div class="aa-tp-month">
        <button type="button" class="aa-tp-step" aria-label="The month before" onClick={() => onMonth(-1)}>
          <Icon of={ChevronLeft} alone />
        </button>
        <span aria-live="polite">{monthTitle(draft.month)}</span>
        <button
          type="button"
          class="aa-tp-step"
          aria-label="The month after"
          disabled={isThisMonth}
          onClick={() => onMonth(1)}
        >
          <Icon of={ChevronRight} alone />
        </button>
      </div>
      <div class="aa-tp-grid">
        {WEEKDAYS.map((day) => (
          <span key={day} class="aa-tp-weekday" aria-hidden="true">
            {day}
          </span>
        ))}
        {cells.map((cell) => {
          const why = marks.get(cell.day) ?? "";
          return (
            <button
              key={cell.day}
              type="button"
              class={cellClass(cell, why !== "")}
              disabled={cell.isFuture}
              aria-pressed={cell.mark !== "" && cell.mark !== "inside"}
              aria-label={cellName(cell, now, why)}
              title={why || undefined}
              onClick={() => onDay(cell.day)}
            >
              {cell.label}
            </button>
          );
        })}
      </div>
      {marks.size ? (
        <p class="aa-tp-legend">
          <span class="aa-tp-legend-today">today</span>
          <span class="aa-tp-legend-mark">a deploy</span>
        </p>
      ) : null}
    </div>
  );
}

function RangeSide({ draft, now }: { draft: Draft; now: Date }) {
  if (draft.pending) {
    return (
      <p class="aa-tp-hint">
        From <strong>{dayWords(draft.pending, now)}</strong>. Now click the last day.
      </p>
    );
  }
  const { label, detail } = describeWindow(draft.window, now);
  return (
    <div class="aa-tp-side-body">
      <span class="aa-tp-kicker">Reading</span>
      <strong class="aa-tp-side-label">{label}</strong>
      <span class="aa-tp-side-detail">{detail}</span>
      <p class="aa-tp-hint">Click a first and a last day on the calendar for a range of whole days.</p>
    </div>
  );
}

function DaysSide({ draft, now, onDrop }: { draft: Draft; now: Date; onDrop: (day: string) => void }) {
  const days = pickedDays(draft.window);
  return (
    <div class="aa-tp-side-body">
      <span class="aa-tp-kicker">Days picked</span>
      {days.length ? (
        <ul class="aa-tp-tokens">
          {days.map((day) => (
            <li key={day} class="aa-tp-token">
              {dayWords(day, now)}
              <button type="button" aria-label={`Take out ${dayWords(day, now)}`} onClick={() => onDrop(day)}>
                <Icon of={X} alone size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class="aa-tp-hint">Click days on the calendar. Each is read as a whole UTC day.</p>
      )}
      {draft.full ? (
        <p class="aa-tp-hint aa-tp-warn">{`At most ${MOST_DAYS} days: each is a read of its own.`}</p>
      ) : null}
      <p class="aa-tp-note">
        For “what happened on each deploy day” or “every Monday this month”. The days between are left out, so less is
        read.
      </p>
    </div>
  );
}

/** The window "One range" starts from: what the tab reads, or the last 24 hours when that's separate days. */
function rangeFrom(value: TimeWindow): TimeWindow {
  if (value.kind !== "days") return value;
  return { kind: "recent", since: DEFAULT_RANGE };
}

function pickedDays(window: TimeWindow): string[] {
  return window.kind === "days" ? window.days : [];
}

function canApply(draft: Draft): boolean {
  if (draft.pending) return false;
  return draft.window.kind !== "days" || draft.window.days.length > 0;
}

function footSentence(draft: Draft, now: Date): string {
  if (draft.pending) return "Pick the last day.";
  if (!canApply(draft)) return "Pick at least one day.";
  return readingSentence(draft.window, now);
}

/** A button saying what a tab reads, opening quick picks, a calendar and a box to type a time into. */
export function TimePicker({ id, value, onPick, allowDays = false, marks = [], disabled }: TimePickerProps) {
  const now = new Date();
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => startingDraft(value, now));
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const typedBox = useRef<HTMLInputElement>(null);
  const shown = describeWindow(value, now);
  const markedDays = new Map(marks.map((mark) => [mark.day, mark.label]));
  const current = presetOf(draft.window, now);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) field.current?.focus();
  };
  const open = () => {
    if (disabled) return;
    setDraft(startingDraft(value, now));
    setOpen(true);
  };
  const commit = (window: TimeWindow) => {
    close(true);
    if (!sameWindow(window, value)) onPick(window);
  };
  const change = (part: Partial<Draft>) => setDraft((was) => ({ ...was, ...part }));

  useOutsideClick(box, isOpen, () => close(false));
  useLayoutEffect(() => {
    if (isOpen) typedBox.current?.focus();
  }, [isOpen]);

  const clickDay = (day: string) => {
    if (draft.mode === "days") {
      const next = toggleDay(pickedDays(draft.window), day);
      if (next === null) change({ full: true });
      else change({ window: { kind: "days", days: next }, full: false, typed: "", said: "" });
      return;
    }
    const clicked = clickRange(draft.pending, day);
    change({ pending: clicked.pending, window: clicked.window ?? draft.window, typed: "", said: "" });
  };
  const switchMode = (mode: Mode) => {
    if (mode === draft.mode) return;
    const window: TimeWindow = mode === "days" ? { kind: "days", days: [] } : rangeFrom(value);
    change({ mode, window, pending: null, full: false, month: monthOfWindow(window, now) });
  };
  const dropDay = (day: string) => {
    change({ window: { kind: "days", days: toggleDay(pickedDays(draft.window), day) ?? [] }, full: false });
  };
  const typed = (text: string) => {
    const got = understand(text, now, { allowDays });
    const part: Partial<Draft> = { typed: text, said: got.says, saidOk: got.window !== null };
    if (got.window) {
      Object.assign(part, {
        window: got.window,
        mode: got.window.kind === "days" ? "days" : "range",
        pending: null,
        month: monthOfWindow(got.window, now),
      });
    }
    change(part);
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === ESCAPE) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === ENTER && event.target === typedBox.current) {
      event.preventDefault();
      if (canApply(draft) && draft.saidOk) commit(draft.window);
    }
  };

  return (
    <div class={`aa-tp${isOpen ? " aa-open" : ""}`} ref={box}>
      <button
        ref={field}
        id={id}
        type="button"
        class="aa-tp-field"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => (isOpen ? close(false) : open())}
      >
        <Icon of={CalendarDays} size={17} />
        <span class="aa-tp-face">
          <span class="aa-tp-label">{shown.label}</span>
          <span class="aa-tp-detail">{shown.detail}</span>
        </span>
        <Icon of={ChevronDown} />
      </button>
      {isOpen ? (
        <div class="aa-tp-pop" role="dialog" aria-label="Pick the time to read" onKeyDown={keyed}>
          <div class="aa-tp-presets">
            {(["recent", "days"] as const).map((group) => (
              <fieldset key={group} class="aa-tp-group">
                <legend class="aa-tp-kicker">{group === "recent" ? "Recent" : "Days"}</legend>
                {PRESETS.filter((preset) => preset.group === group).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    class={preset.id === current?.id ? "aa-tp-preset aa-on" : "aa-tp-preset"}
                    aria-pressed={preset.id === current?.id}
                    onClick={() => commit(preset.window(now))}
                  >
                    <span>{preset.label}</span>
                    {preset.short ? <code>{preset.short}</code> : null}
                  </button>
                ))}
              </fieldset>
            ))}
          </div>
          <div class="aa-tp-main">
            <div class="aa-tp-top">
              {allowDays ? (
                <div class="aa-tp-modes">
                  <button type="button" aria-pressed={draft.mode === "range"} onClick={() => switchMode("range")}>
                    One range
                  </button>
                  <button type="button" aria-pressed={draft.mode === "days"} onClick={() => switchMode("days")}>
                    Separate days
                  </button>
                </div>
              ) : null}
              <input
                ref={typedBox}
                class="aa-tp-type"
                type="text"
                aria-label="Type a time to read"
                aria-describedby={`${id}-said`}
                placeholder={
                  allowDays ? "7d, yesterday, nov 3 to nov 9, or nov 3, nov 12" : "7d, 90m, yesterday, nov 3 to nov 9"
                }
                autocomplete="off"
                spellcheck={false}
                value={draft.typed}
                onInput={(event) => typed(event.currentTarget.value)}
              />
            </div>
            <p id={`${id}-said`} class={`aa-tp-said${draft.saidOk ? "" : " aa-tp-warn"}`} aria-live="polite">
              {draft.said}
            </p>
            <div class="aa-tp-body">
              <Calendar
                draft={draft}
                now={now}
                marks={markedDays}
                onDay={clickDay}
                onMonth={(step) => change({ month: stepMonth(draft.month, step) })}
              />
              <div class="aa-tp-side">
                {draft.mode === "days" ? (
                  <DaysSide draft={draft} now={now} onDrop={dropDay} />
                ) : (
                  <RangeSide draft={draft} now={now} />
                )}
              </div>
            </div>
            <div class="aa-tp-foot">
              <span class="aa-tp-sentence">{footSentence(draft, now)}</span>
              <div class="aa-tp-actions">
                <button type="button" class="aa-ghost" onClick={() => close(true)}>
                  Cancel
                </button>
                <button
                  type="button"
                  class="aa-tp-apply"
                  disabled={!canApply(draft)}
                  onClick={() => commit(draft.window)}
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

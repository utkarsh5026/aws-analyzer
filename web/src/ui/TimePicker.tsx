/**
 * The page's one time picker: a button saying what a tab reads ("Last 7 days", "Nov 25 00:00 → now · UTC") that
 * opens a panel of quick picks beside a calendar. A quick pick applies at once; on the calendar, "One range" takes
 * two clicks (its first and last day) and "Separate days" ticks days one by one (where the tab can read them, with
 * `allowDays`); a box understands what's typed ("7d", "yesterday", "nov 3 to nov 9", "nov 9, nov 27"). Apply or
 * Enter reads it, Esc or a click outside leaves it as it was. Days the tab knows something about (`marks`: deploys)
 * are underlined. A page that reads whole days, or not very far back, passes its `limits`: the quick picks it can't
 * read are left out, and a longer window says so instead of being read. Every day is a UTC day. Below 680px the panel opens as a sheet from the bottom of the screen.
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
  presetOf,
  presetsFor,
  readingSentence,
  sameWindow,
  stepMonth,
  type TimeWindow,
  toggleDay,
  understand,
  type WindowLimits,
  windowProblem,
} from "../lib/timeWindow";
import { Icon } from "./Icon";
import { GHOST } from "./look";
import { useOutsideClick } from "./RegionPicker";

const TP_DAY = [
  "aa-tp-day tw:[.aa-tp_&]:h-9 tw:[.aa-tp_&]:p-0 tw:[.aa-tp_&]:border-0 tw:[.aa-tp_&]:rounded-lg",
  "tw:[.aa-tp_&]:[background:transparent] tw:[.aa-tp_&]:text-ink tw:[.aa-tp_&]:[font-style:inherit]",
  "tw:[.aa-tp_&]:[font-variant:inherit] tw:[.aa-tp_&]:[font-weight:inherit]",
  "tw:[.aa-tp_&]:leading-[inherit] tw:[.aa-tp_&]:[font-family:inherit] tw:[.aa-tp_&]:text-[.86rem]",
  "tw:[.aa-tp_&]:cursor-pointer",
  "tw:[.aa-tp_&:hover:not(:disabled):not(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:bg-paper-2",
  "tw:[.aa-tp_&:disabled]:opacity-30 tw:[.aa-tp_&:disabled]:cursor-default",
  "tw:[.aa-tp_&:is(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:bg-accent",
  "tw:[.aa-tp_&:is(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:text-surface",
  "tw:[.aa-tp_&:is(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:font-semibold",
].join(" ");
const TP_TODAY = [
  "aa-tp-today tw:[.aa-tp_&]:[box-shadow:inset_0_0_0_1.5px_var(--accent)]",
  "tw:[.aa-tp_&:is(html_*)]:font-semibold",
].join(" ");
const TP_MARKED = [
  "aa-tp-marked",
  "tw:[.aa-tp_&:not(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:[box-shadow:inset_0_-3px_0_var(--bad)]",
  "tw:[.aa-tp_&.aa-tp-today:not(.aa-tp-start,.aa-tp-end,.aa-tp-single,.aa-tp-picked)]:[box-shadow:inset_0_0_0_1.5px_var(--accent),inset_0_-3px_0_var(--bad)]",
].join(" ");
const TP_CALENDAR = [
  "aa-tp-calendar tw:flex tw:flex-col tw:gap-1 tw:w-[300px] tw:max-w-full",
  "tw:[@media(max-width:680px)]:w-full",
].join(" ");
const TP_STEP = [
  "aa-tp-step tw:[.aa-tp_&]:inline-flex tw:[.aa-tp_&]:items-center tw:[.aa-tp_&]:justify-center",
  "tw:[.aa-tp_&]:w-8 tw:[.aa-tp_&]:h-8 tw:[.aa-tp_&]:border-0 tw:[.aa-tp_&]:rounded-lg",
  "tw:[.aa-tp_&]:[background:transparent] tw:[.aa-tp_&]:text-muted tw:[.aa-tp_&]:cursor-pointer",
  "tw:[.aa-tp_&:hover:not(:disabled)]:bg-paper-2 tw:[.aa-tp_&:hover:not(:disabled)]:text-ink",
  "tw:[.aa-tp_&:disabled]:opacity-35 tw:[.aa-tp_&:disabled]:cursor-default",
].join(" ");
const TP_LEGEND = [
  "aa-tp-legend tw:flex tw:gap-3.5 tw:mt-1 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.74rem]",
  "tw:[&_span]:inline-flex tw:[&_span]:items-center tw:[&_span]:gap-1.5",
  "tw:[&_span::before]:[content:''] tw:[&_span::before]:w-2.5 tw:[&_span::before]:h-2.5",
  "tw:[&_span::before]:rounded-[3px]",
].join(" ");
const TP_LEGEND_TODAY = [
  "aa-tp-legend-today tw:[&::before]:[box-shadow:inset_0_0_0_1.5px_var(--accent)]",
  "tw:[&::before]:rounded-[50%]",
].join(" ");
const TP_HINT = "aa-tp-hint tw:mt-1 tw:mx-0 tw:mb-0 tw:[&]:text-muted tw:text-[.84rem] tw:[&.aa-tp-warn]:text-warn";
const TP_SIDE_BODY = "aa-tp-side-body tw:flex tw:flex-col tw:gap-1.5";
const TP_KICKER = [
  "aa-tp-kicker tw:pt-0 tw:px-2 tw:pb-1 tw:text-muted tw:text-[.7rem] tw:[letter-spacing:.06em]",
  "tw:uppercase tw:[.aa-tp-side-body_&]:p-0",
].join(" ");
const TP_TOKEN = [
  "aa-tp-token tw:inline-flex tw:items-center tw:gap-0.5 tw:pt-0.5 tw:pr-[3px] tw:pb-0.5 tw:pl-2.5",
  "tw:rounded-full tw:bg-accent-soft tw:text-accent-deep tw:text-[.86rem] tw:[&_button]:inline-flex",
  "tw:[&_button]:items-center tw:[&_button]:justify-center tw:[&_button]:w-6 tw:[&_button]:h-6",
  "tw:[&_button]:border-0 tw:[&_button]:rounded-[50%] tw:[&_button]:[background:transparent]",
  "tw:[&_button]:text-inherit tw:[&_button]:cursor-pointer tw:[&_button:hover]:bg-surface",
].join(" ");
const TP_WARN = "aa-tp-warn tw:[&]:text-bad";
const TP_NOTE = [
  "aa-tp-note tw:mt-1.5 tw:mx-0 tw:mb-0 tw:py-2 tw:px-2.5 tw:border tw:border-line tw:rounded-[9px]",
  "tw:bg-paper tw:text-muted tw:text-[.8rem]",
].join(" ");
const TP = [
  "aa-tp tw:relative tw:inline-flex tw:min-w-0",
  "tw:[&_:is(button,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,input):focus-visible]:[outline-offset:2px]",
  "tw:[&:is(html_*)_.aa-tp-inside]:rounded-none tw:[&:is(html_*)_.aa-tp-inside]:bg-accent-soft",
  "tw:[&:is(html_*):is(html_*)_.aa-tp-inside]:text-accent-deep",
  "tw:[&:is(html_*)_.aa-tp-start]:[border-radius:8px_0_0_8px]",
  "tw:[&:is(html_*)_.aa-tp-end]:[border-radius:0_8px_8px_0] tw:[@media(max-width:680px)]:w-full",
].join(" ");
const TP_FIELD = [
  "aa-tp-field tw:[.aa-tp_&]:flex tw:[.aa-tp_&]:items-center tw:[.aa-tp_&]:gap-2.5",
  "tw:[.aa-tp_&]:min-h-11 tw:[.aa-tp_&]:py-[5px] tw:[.aa-tp_&]:px-3 tw:[.aa-tp_&]:border",
  "tw:[.aa-tp_&]:border-line-2 tw:[.aa-tp_&]:rounded-[10px] tw:[.aa-tp_&]:bg-surface",
  "tw:[.aa-tp_&]:text-ink tw:[.aa-tp_&:is(html_*)]:[font:inherit] tw:[.aa-tp_&]:text-left",
  "tw:[.aa-tp_&]:cursor-pointer tw:[.aa-tp_&:hover:not(:disabled)]:border-accent",
  "tw:[.aa-tp.aa-open_&]:border-accent tw:[.aa-tp_&:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[.aa-tp_&:focus-visible]:[outline-offset:2px] tw:[.aa-tp_&:disabled]:cursor-default",
  "tw:[.aa-tp_&:disabled]:opacity-70 tw:[@media(max-width:680px)]:[.aa-tp_&]:w-full",
].join(" ");
const TP_DETAIL =
  "aa-tp-detail tw:text-muted tw:text-[.76rem] tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis";
const TP_POP = [
  "aa-tp-pop tw:absolute tw:top-[100%] tw:left-0 tw:z-30 tw:mt-1.5 tw:w-[min(860px,calc(100vw_-_32px))]",
  "tw:grid tw:grid-cols-[200px_minmax(0,1fr)] tw:border tw:border-line-2 tw:rounded-[14px]",
  "tw:bg-surface tw:[box-shadow:0_12px_32px_rgba(20,16,12,.16)] tw:overflow-hidden",
  "tw:[@media(max-width:680px)]:fixed tw:[@media(max-width:680px)]:top-auto",
  "tw:[@media(max-width:680px)]:left-2 tw:[@media(max-width:680px)]:right-2",
  "tw:[@media(max-width:680px)]:bottom-[calc(8px_+_env(safe-area-inset-bottom,0px))]",
  "tw:[@media(max-width:680px)]:w-auto tw:[@media(max-width:680px)]:max-h-[82vh]",
  "tw:[@media(max-width:680px)]:overflow-y-auto tw:[@media(max-width:680px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const TP_PRESETS = [
  "aa-tp-presets tw:flex tw:flex-col tw:gap-2.5 tw:py-3.5 tw:px-2 tw:bg-paper tw:border-r",
  "tw:border-r-line tw:overflow-y-auto tw:[@media(max-width:680px)]:flex-row",
  "tw:[@media(max-width:680px)]:flex-wrap tw:[@media(max-width:680px)]:border-r-0",
  "tw:[@media(max-width:680px)]:border-b tw:[@media(max-width:680px)]:border-b-line",
].join(" ");
const TP_GROUP = [
  "aa-tp-group tw:flex tw:flex-col tw:gap-[1px] tw:min-w-0 tw:m-0 tw:p-0 tw:border-0",
  "tw:[@media(max-width:680px)]:flex-row tw:[@media(max-width:680px)]:flex-wrap",
  "tw:[@media(max-width:680px)]:items-center",
].join(" ");
const TP_PRESET = [
  "aa-tp-preset tw:[.aa-tp_&]:flex tw:[.aa-tp_&]:items-center tw:[.aa-tp_&]:justify-between",
  "tw:[.aa-tp_&]:gap-2 tw:[.aa-tp_&]:min-h-8.5 tw:[.aa-tp_&]:py-0 tw:[.aa-tp_&]:px-2.5",
  "tw:[.aa-tp_&]:border-0 tw:[.aa-tp_&]:rounded-lg tw:[.aa-tp_&]:[background:transparent]",
  "tw:[.aa-tp_&]:text-ink tw:[.aa-tp_&]:[font-style:inherit] tw:[.aa-tp_&]:[font-variant:inherit]",
  "tw:[.aa-tp_&]:[font-weight:inherit] tw:[.aa-tp_&]:leading-[inherit]",
  "tw:[.aa-tp_&]:[font-family:inherit] tw:[.aa-tp_&]:text-[.88rem] tw:[.aa-tp_&]:text-left",
  "tw:[.aa-tp_&]:cursor-pointer tw:[.aa-tp_&_code]:[font:.74rem_var(--mono)]",
  "tw:[.aa-tp_&_code]:text-muted tw:[.aa-tp_&:hover]:bg-paper-2",
  "tw:[.aa-tp_&:is(html_*).aa-on]:bg-accent-soft tw:[.aa-tp_&.aa-on]:text-accent-deep",
  "tw:[.aa-tp_&.aa-on]:font-semibold tw:[@media(max-width:680px)]:[.aa-tp_&_code]:hidden",
].join(" ");
const TP_MODES = [
  "aa-tp-modes tw:flex tw:p-[3px] tw:rounded-[10px] tw:bg-paper-2 tw:[&_button]:min-h-8",
  "tw:[&_button]:py-0 tw:[&_button]:px-3 tw:[&_button]:border-0 tw:[&_button]:rounded-lg",
  "tw:[&_button]:[background:transparent] tw:[&_button]:text-ink tw:[&_button]:[font-style:inherit]",
  "tw:[&_button]:[font-variant:inherit] tw:[&_button]:[font-weight:inherit]",
  "tw:[&_button]:leading-[inherit] tw:[&_button]:[font-family:inherit] tw:[&_button]:text-[.86rem]",
  "tw:[&_button]:cursor-pointer tw:[&_button[aria-pressed='true']]:bg-surface",
  "tw:[&_button[aria-pressed='true']]:font-semibold",
  "tw:[&_button[aria-pressed='true']]:[box-shadow:var(--shadow)]",
].join(" ");
const TP_TYPE = [
  "aa-tp-type tw:[&:is(input)]:[flex:1_1_240px] tw:[&:is(input)]:min-w-0 tw:[&:is(input)]:min-h-9",
  "tw:[&:is(input)]:py-1.5 tw:[&:is(input)]:px-2.5 tw:[&:is(input)]:border",
  "tw:[&:is(input)]:border-line-2 tw:[&:is(html_*):is(input)]:rounded-[9px] tw:[&:is(input)]:bg-page",
  "tw:[&:is(input)]:text-ink tw:[&:is(input)]:[font:.84rem_var(--mono)]",
  "tw:[&:is(html_*):is(html_*):is(html_*):focus:is(input)]:[outline:none]",
  "tw:[&:focus:is(input)]:border-accent",
].join(" ");
const TP_FOOT = [
  "aa-tp-foot tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:pt-3 tw:border-t",
  "tw:border-t-line",
].join(" ");
const TP_APPLY = [
  "aa-tp-apply tw:[.aa-tp_&]:min-h-9 tw:[.aa-tp_&]:py-0 tw:[.aa-tp_&]:px-4.5 tw:[.aa-tp_&]:border-0",
  "tw:[.aa-tp_&]:rounded-[9px] tw:[.aa-tp_&]:bg-accent tw:[.aa-tp_&]:text-surface",
  "tw:[.aa-tp_&]:[font-style:inherit] tw:[.aa-tp_&]:[font-variant:inherit]",
  "tw:[.aa-tp_&]:text-[length:inherit] tw:[.aa-tp_&]:leading-[inherit]",
  "tw:[.aa-tp_&]:[font-family:inherit] tw:[.aa-tp_&]:font-semibold tw:[.aa-tp_&]:cursor-pointer",
  "tw:[.aa-tp_&:hover:not(:disabled)]:bg-accent-deep tw:[.aa-tp_&:disabled]:opacity-45",
  "tw:[.aa-tp_&:disabled]:cursor-default",
].join(" ");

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
  /** What the page can read, when that isn't any stretch of time. */
  limits?: WindowLimits | undefined;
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
  const names = [TP_DAY];
  if (!cell.inMonth) names.push("aa-tp-other tw:[.aa-tp_&:is(html_*)]:text-muted");
  if (cell.isToday) names.push(TP_TODAY);
  if (cell.mark) names.push(`aa-tp-${cell.mark}`);
  if (cell.mark === "inside" && cell.rowStart)
    names.push("aa-tp-row-start tw:[.aa-tp_&.aa-tp-inside]:[border-radius:8px_0_0_8px]");
  if (cell.mark === "inside" && cell.rowEnd)
    names.push("aa-tp-row-end tw:[.aa-tp_&:is(html_*).aa-tp-inside]:[border-radius:0_8px_8px_0]");
  if (marked) names.push(TP_MARKED);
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
  limits: WindowLimits | undefined;
  marks: Map<string, string>;
  onDay: (day: string) => void;
  onMonth: (step: number) => void;
}

function Calendar({ draft, now, limits, marks, onDay, onMonth }: CalendarProps) {
  const cells = monthCells(draft.month, { window: draft.window, pending: draft.pending, now, limits });
  const isThisMonth = draft.month.year === now.getUTCFullYear() && draft.month.month === now.getUTCMonth();
  return (
    <div class={TP_CALENDAR}>
      <div class="aa-tp-month tw:flex tw:items-center tw:justify-between tw:font-semibold tw:text-[.92rem]">
        <button type="button" class={TP_STEP} aria-label="The month before" onClick={() => onMonth(-1)}>
          <Icon of={ChevronLeft} alone />
        </button>
        <span aria-live="polite">{monthTitle(draft.month)}</span>
        <button
          type="button"
          class={TP_STEP}
          aria-label="The month after"
          disabled={isThisMonth}
          onClick={() => onMonth(1)}
        >
          <Icon of={ChevronRight} alone />
        </button>
      </div>
      <div class="aa-tp-grid tw:grid tw:grid-cols-[repeat(7,minmax(0,1fr))] tw:gap-y-[3px]">
        {WEEKDAYS.map((day) => (
          <span
            key={day}
            class="aa-tp-weekday tw:pb-0.5 tw:text-muted tw:text-[.72rem] tw:text-center"
            aria-hidden="true"
          >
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
              disabled={cell.isFuture || cell.isTooOld}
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
        <p class={TP_LEGEND}>
          <span class={TP_LEGEND_TODAY}>today</span>
          <span class="aa-tp-legend-mark tw:[&::before]:bg-bad">a deploy</span>
        </p>
      ) : null}
    </div>
  );
}

function RangeSide({ draft, now, limits }: Pick<CalendarProps, "draft" | "now" | "limits">) {
  if (draft.pending) {
    return (
      <p class={TP_HINT}>
        From <strong>{dayWords(draft.pending, now)}</strong>. Now click the last day.
      </p>
    );
  }
  const { label, detail } = describeWindow(draft.window, now, limits);
  return (
    <div class={TP_SIDE_BODY}>
      <span class={TP_KICKER}>Reading</span>
      <strong class="aa-tp-side-label tw:text-[1.02rem]">{label}</strong>
      <span class="aa-tp-side-detail tw:text-muted tw:text-[.84rem]">{detail}</span>
      <p class={TP_HINT}>Click a first and a last day on the calendar for a range of whole days.</p>
    </div>
  );
}

function DaysSide({ draft, now, onDrop }: { draft: Draft; now: Date; onDrop: (day: string) => void }) {
  const days = pickedDays(draft.window);
  return (
    <div class={TP_SIDE_BODY}>
      <span class={TP_KICKER}>Days picked</span>
      {days.length ? (
        <ul class="aa-tp-tokens tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none">
          {days.map((day) => (
            <li key={day} class={TP_TOKEN}>
              {dayWords(day, now)}
              <button type="button" aria-label={`Take out ${dayWords(day, now)}`} onClick={() => onDrop(day)}>
                <Icon of={X} alone size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class={TP_HINT}>Click days on the calendar. Each is read as a whole UTC day.</p>
      )}
      {draft.full ? (
        <p class={`${TP_HINT} ${TP_WARN}`}>{`At most ${MOST_DAYS} days: each is a read of its own.`}</p>
      ) : null}
      <p class={TP_NOTE}>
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

function canApply(draft: Draft, now: Date, limits: WindowLimits | undefined): boolean {
  if (draft.pending || windowProblem(draft.window, now, limits)) return false;
  return draft.window.kind !== "days" || draft.window.days.length > 0;
}

function footSentence(draft: Draft, now: Date, limits: WindowLimits | undefined): string {
  if (draft.pending) return "Pick the last day.";
  const problem = windowProblem(draft.window, now, limits);
  if (problem) return problem;
  if (!canApply(draft, now, limits)) return "Pick at least one day.";
  return readingSentence(draft.window, now, limits);
}

/** A button saying what a tab reads, opening quick picks, a calendar and a box to type a time into. */
export function TimePicker({ id, value, onPick, allowDays = false, marks = [], limits, disabled }: TimePickerProps) {
  const now = new Date();
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => startingDraft(value, now));
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const typedBox = useRef<HTMLInputElement>(null);
  const shown = describeWindow(value, now, limits);
  const markedDays = new Map(marks.map((mark) => [mark.day, mark.label]));
  const current = presetOf(draft.window, now);
  const presets = presetsFor(now, limits);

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
    const got = understand(text, now, { allowDays, limits });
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
      if (canApply(draft, now, limits) && draft.saidOk) commit(draft.window);
    }
  };

  return (
    <div class={`${TP}${isOpen ? " aa-open" : ""}`} ref={box}>
      <button
        ref={field}
        id={id}
        type="button"
        class={TP_FIELD}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => (isOpen ? close(false) : open())}
      >
        <Icon of={CalendarDays} size={17} />
        <span class="aa-tp-face tw:flex tw:flex-col tw:min-w-0 tw:leading-[1.25]">
          <span class="aa-tp-label tw:font-semibold tw:text-[.92rem] tw:whitespace-nowrap">{shown.label}</span>
          <span class={TP_DETAIL}>{shown.detail}</span>
        </span>
        <Icon of={ChevronDown} />
      </button>
      {isOpen ? (
        <div class={TP_POP} role="dialog" aria-label="Pick the time to read" onKeyDown={keyed}>
          <div class={TP_PRESETS}>
            {(["recent", "days"] as const)
              .filter((group) => presets.some((preset) => preset.group === group))
              .map((group) => (
                <fieldset key={group} class={TP_GROUP}>
                  <legend class={TP_KICKER}>{group === "recent" ? "Recent" : "Days"}</legend>
                  {presets
                    .filter((preset) => preset.group === group)
                    .map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        class={preset.id === current?.id ? `${TP_PRESET} aa-on` : TP_PRESET}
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
          <div class="aa-tp-main tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0 tw:py-4 tw:px-4.5">
            <div class="aa-tp-top tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
              {allowDays ? (
                <div class={TP_MODES}>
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
                class={TP_TYPE}
                type="text"
                aria-label="Type a time to read"
                aria-describedby={`${id}-said`}
                placeholder={
                  limits && limits.clock !== "moments"
                    ? "3d, yesterday, nov 3 to nov 9"
                    : allowDays
                      ? "7d, yesterday, nov 3 to nov 9, or nov 3, nov 12"
                      : "7d, 90m, yesterday, nov 3 to nov 9"
                }
                autocomplete="off"
                spellcheck={false}
                value={draft.typed}
                onInput={(event) => typed(event.currentTarget.value)}
              />
            </div>
            <p
              id={`${id}-said`}
              class={`aa-tp-said tw:min-h-[1.2em] tw:-mt-1 tw:mx-0 tw:mb-0 tw:text-ok tw:text-[.82rem] ${draft.saidOk ? "" : ` ${TP_WARN}`}`}
              aria-live="polite"
            >
              {draft.said}
            </p>
            <div class="aa-tp-body tw:flex tw:flex-wrap tw:gap-5.5">
              <Calendar
                draft={draft}
                now={now}
                limits={limits}
                marks={markedDays}
                onDay={clickDay}
                onMonth={(step) => change({ month: stepMonth(draft.month, step) })}
              />
              <div class="aa-tp-side tw:[flex:1_1_220px] tw:min-w-0">
                {draft.mode === "days" ? (
                  <DaysSide draft={draft} now={now} onDrop={dropDay} />
                ) : (
                  <RangeSide draft={draft} now={now} limits={limits} />
                )}
              </div>
            </div>
            <div class={TP_FOOT}>
              <span class="aa-tp-sentence tw:[flex:1_1_260px] tw:text-[.88rem]">
                {footSentence(draft, now, limits)}
              </span>
              <div class="aa-tp-actions tw:flex tw:gap-2">
                <button type="button" class={GHOST} onClick={() => close(true)}>
                  Cancel
                </button>
                <button
                  type="button"
                  class={TP_APPLY}
                  disabled={!canApply(draft, now, limits)}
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

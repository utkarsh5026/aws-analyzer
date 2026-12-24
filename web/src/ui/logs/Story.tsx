/**
 * When it went wrong: the errors over the window in red, over how much was written, and under them a lane for each
 * error on the same clock, a dot for each slice it was logged in, with whether it's new, still happening or over.
 * A click on an error, or a drag across the chart, narrows the lines below to it.
 */

import { ArrowRight, Route, X, ZoomIn } from "lucide-preact";
import type { RefObject } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { EarlierPage, LineBucket, LinesPage, PageProblem } from "../../api/logs";
import { lineTime, type Narrowed, runLink, type Slice } from "../../lib/logsPage";
import {
  axisMoments,
  axisWords,
  changeOf,
  changeSentence,
  dotSize,
  foundIn,
  isInside,
  placeAt,
  sliceBetween,
  tellsNewApart,
  volumeHeight,
  wholeFrom,
} from "../../lib/logsStory";
import { lineRequestPage } from "../../lib/logsTrace";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Counted, whole } from "../overview/Parts";

const LANES_SHOWN = 6;
const AXIS_MOMENTS = 5;
const LEAST_HEIGHT = 4;
const COLUMNS = "tw:grid tw:grid-cols-[360px_minmax(0,1fr)] tw:gap-x-5";
const NUMBERS = [
  "tw:flex tw:items-end tw:gap-6 tw:m-0 tw:pb-1 tw:[&_dt]:text-muted tw:[&_dt]:text-[.76rem] tw:[&_dd]:m-0",
  "tw:[&_dd]:text-[1.5rem] tw:[&_dd]:leading-tight tw:[&_dd]:font-semibold tw:[&_dd]:[letter-spacing:-.01em]",
  "tw:[&_dd]:[font-variant-numeric:tabular-nums]",
].join(" ");
const BARS = [
  "aa-lg-bars tw:relative tw:flex tw:items-stretch tw:h-[104px] tw:border-b tw:border-b-line-2 tw:cursor-crosshair",
  "tw:select-none tw:touch-none",
].join(" ");
const BAR = [
  "aa-lg-bar tw:relative tw:flex-1 tw:min-w-0 tw:p-0 tw:border-0 tw:[background:none] tw:cursor-crosshair",
  "tw:[&.aa-off]:opacity-30 tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const VOLUME = [
  "tw:absolute tw:bottom-0 tw:inset-x-0 tw:bg-[color-mix(in_srgb,var(--ink)_9%,var(--surface))] tw:[transform-box:fill-box] tw:origin-bottom",
  "tw:motion-safe:[animation:aa-grow-up_.6s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[&.aa-part]:[background:repeating-linear-gradient(135deg,color-mix(in_srgb,var(--ink)_13%,var(--surface))_0_3px,transparent_3px_6px)]",
].join(" ");
const ERRORS = [
  "tw:absolute tw:bottom-0 tw:inset-x-[1.5px] tw:rounded-t-[2px] tw:bg-bad tw:origin-bottom",
  "tw:motion-safe:[animation:aa-grow-up_.7s_cubic-bezier(.2,.7,.2,1)_.15s_both]",
].join(" ");
const LANE_ROW = [
  "aa-lg-problem tw:w-full tw:items-center tw:py-2 tw:px-0 tw:border-0 tw:[background:none] tw:[font:inherit]",
  "tw:text-ink tw:text-left tw:cursor-pointer tw:rounded-md tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
  "tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const LANE = [
  "aa-lg-lane tw:relative tw:flex tw:items-center tw:h-6 tw:before:absolute tw:before:inset-x-0 tw:before:top-1/2",
  "tw:before:h-px tw:before:bg-line tw:before:content-['']",
].join(" ");
const DOT = [
  "tw:relative tw:block tw:flex-none tw:rounded-full tw:bg-bad tw:[box-shadow:0_0_0_1.5px_var(--surface)]",
  "tw:motion-safe:[animation:aa-rise_.4s_ease_both]",
].join(" ");
const TAG = [
  "aa-lg-tag tw:inline-flex tw:items-center tw:gap-1 tw:px-1.5 tw:rounded-full tw:text-[.7rem] tw:font-medium",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-new]:bg-bad tw:[&.aa-new]:text-surface tw:[&.aa-more]:bg-bad-soft",
  "tw:[&.aa-more]:text-bad",
].join(" ");
const PICKED = "tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:pl-[3.2em] tw:pb-2.5 tw:text-[.84rem]";

/** A bar's height, tall enough to see when there's anything to it. */
function heightOf(share: number): string {
  return share ? `${Math.max(LEAST_HEIGHT, share)}%` : "0";
}

function barWords(bucket: LineBucket, now: Date): string {
  const when = `${lineTime(bucket.start, now)} to ${lineTime(bucket.end, now)}`;
  return `${when}: ${whole(bucket.lines)} lines, ${whole(bucket.errors)} of them errors`;
}

/** The slices picked by a drag from one bar to another, told once it ends; `reach` is where it is meanwhile. */
function useDrag(box: RefObject<HTMLElement | null>, buckets: LineBucket[], onSlice: (slice: Slice | null) => void) {
  const [reach, setReach] = useState<{ from: number; to: number } | null>(null);
  const held = useRef(reach);
  const move = (next: { from: number; to: number } | null) => {
    held.current = next;
    setReach(next);
  };
  const placeOf = (event: PointerEvent) => {
    const at = box.current?.getBoundingClientRect();
    return at ? placeAt(event.clientX - at.left, at.width, buckets.length) : 0;
  };
  const latest = useRef(onSlice);
  latest.current = onSlice;
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (held.current) move({ from: held.current.from, to: placeOf(event) });
    };
    const onEnd = () => {
      if (!held.current) return;
      latest.current(sliceBetween(buckets, held.current.from, held.current.to));
      move(null);
    };
    const onCancel = () => move(null);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onEnd);
    addEventListener("pointercancel", onCancel);
    return () => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onEnd);
      removeEventListener("pointercancel", onCancel);
    };
  }, [buckets]);
  const begin = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const at = placeOf(event);
    move({ from: at, to: at });
  };
  return { reach, begin };
}

interface BarsProps {
  page: LinesPage;
  slice: Slice | null;
  onSlice: (slice: Slice | null) => void;
  onHover: (place: number | null) => void;
}

function Bars({ page, slice, onSlice, onHover }: BarsProps) {
  const { buckets } = page;
  const now = new Date();
  const box = useRef<HTMLDivElement>(null);
  const isSame = (next: Slice | null) => next?.start === slice?.start && next?.end === slice?.end;
  const pick = (next: Slice | null) => onSlice(isSame(next) ? null : next);
  const { reach, begin } = useDrag(box, buckets, pick);
  const shown = reach ? sliceBetween(buckets, reach.from, reach.to) : slice;
  const mostLines = Math.max(1, ...buckets.map((bucket) => bucket.lines));
  const mostErrors = Math.max(1, ...buckets.map((bucket) => bucket.errors));
  const from = wholeFrom(page.groups);
  return (
    <div ref={box} class={BARS} onPointerDown={begin} onPointerLeave={() => onHover(null)}>
      {buckets.map((bucket, place) => {
        const isPart = from !== null && Date.parse(bucket.start) < from;
        return (
          <button
            key={bucket.start}
            type="button"
            class={`${BAR}${shown && !isInside(bucket, shown) ? " aa-off" : ""}`}
            aria-pressed={Boolean(slice && isInside(bucket, slice))}
            aria-label={barWords(bucket, now)}
            onPointerEnter={() => onHover(place)}
            onClick={(event) => {
              if (event.detail === 0) pick({ start: bucket.start, end: bucket.end });
            }}
          >
            <span
              class={`${VOLUME}${isPart ? " aa-part" : ""}`}
              style={{ height: heightOf(volumeHeight(bucket.lines, mostLines)) }}
            />
            <span class={ERRORS} style={{ height: heightOf((bucket.errors / mostErrors) * 100) }} />
          </button>
        );
      })}
    </div>
  );
}

function places(problem: PageProblem, labels: Map<string, string>): string {
  const [first, ...rest] = problem.groups;
  if (!first) return "";
  return rest.length ? `${problem.groups.length} log groups` : (labels.get(first[0]) ?? first[0]);
}

interface TagsProps {
  problem: PageProblem;
  earlier: EarlierPage | null;
  marksNew: boolean;
}

/** How often it comes beside the time before, when that says something about this error and not the others. */
function Tags({ problem, earlier, marksNew }: TagsProps) {
  const change = changeOf(problem, earlier);
  const before = earlier?.counts[problem.key] ?? 0;
  return (
    <>
      {change === "new" && marksNew ? <span class={`${TAG} aa-new`}>New</span> : null}
      {change === "more" ? <span class={`${TAG} aa-more`}>{`up from ${whole(before)}`}</span> : null}
      {change === "fewer" ? <span class={TAG}>{`down from ${whole(before)}`}</span> : null}
    </>
  );
}

/** Whether an error goes on, in words: only a window that runs up to now can say it's still happening. */
function stateWords(problem: PageProblem, endsNow: boolean, now: Date): string {
  const last = lineTime(problem.last, now);
  if (problem.state === "stopped") return `stopped after ${last}`;
  return problem.state === "going" && endsNow ? `still happening, last ${last}` : `last ${last}`;
}

function Lane({ problem, step }: { problem: PageProblem; step: number }) {
  const most = Math.max(1, ...problem.counts);
  return (
    <span class={LANE} aria-hidden="true">
      {problem.counts.map((count, place) => {
        const size = `${dotSize(count, most)}px`;
        return (
          <span key={place} class="tw:flex tw:flex-1 tw:min-w-0 tw:justify-center">
            {count ? (
              <span
                class={DOT}
                style={{ width: size, height: size, "animation-delay": `${step * 60 + place * 8}ms` }}
              />
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

/** Where a picked error leads: the request it last broke, or the run that wrote it. */
function PickedProblem({ problem }: { problem: PageProblem }) {
  const request = lineRequestPage(problem.newest);
  const run = runLink(problem.newest);
  return (
    <div class={PICKED}>
      <span class="tw:text-muted">Its lines are below.</span>
      {request ? (
        <a class={GHOST} href={request}>
          <Icon of={Route} /> Follow the last request it broke
        </a>
      ) : null}
      {run ? (
        <a class={GHOST} href={run.href}>
          {run.label} <Icon of={ArrowRight} />
        </a>
      ) : null}
    </div>
  );
}

interface ProblemsProps {
  page: LinesPage;
  earlier: EarlierPage | null;
  endsNow: boolean;
  picked: string | null;
  onPick: (pattern: string | null) => void;
}

function Problems({ page, earlier, endsNow, picked, onPick }: ProblemsProps) {
  const [showsAll, setShowsAll] = useState(false);
  const now = new Date();
  const labels = new Map(page.groups.map((group) => [group.name, group.label]));
  const marksNew = tellsNewApart(page.problems, earlier);
  const left = page.problems.length - LANES_SHOWN;
  return (
    <>
      <ul class="tw:m-0 tw:p-0 tw:list-none" aria-label="What keeps failing">
        {page.problems.slice(0, showsAll ? undefined : LANES_SHOWN).map((problem, step) => {
          const isOn = picked === problem.key;
          return (
            <li key={problem.key} class="tw:border-t tw:border-t-line tw:first:border-t-0">
              <button
                type="button"
                class={`${COLUMNS} ${LANE_ROW}${isOn ? " aa-on" : ""}`}
                aria-pressed={isOn}
                title={problem.headline}
                onClick={() => onPick(isOn ? null : problem.key)}
              >
                <span class="tw:grid tw:grid-cols-[2.6em_minmax(0,1fr)] tw:gap-x-2.5 tw:items-baseline tw:min-w-0">
                  <span class="tw:text-bad tw:font-semibold tw:text-right">{`${whole(problem.count)}×`}</span>
                  <span class="tw:font-mono tw:text-[.8rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
                    {problem.headline}
                  </span>
                  <span class="tw:col-start-2 tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.76rem]">
                    <Tags problem={problem} earlier={earlier} marksNew={marksNew} />
                    {`${places(problem, labels)} · ${stateWords(problem, endsNow, now)}`}
                  </span>
                </span>
                <Lane problem={problem} step={step} />
              </button>
              {isOn ? <PickedProblem problem={problem} /> : null}
            </li>
          );
        })}
      </ul>
      {left > 0 ? (
        <button type="button" class={`${GHOST} tw:mt-2`} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? "Show fewer errors" : `Show ${left} more ${left === 1 ? "error" : "errors"}`}
        </button>
      ) : null}
    </>
  );
}

interface SliceLineProps {
  page: LinesPage;
  slice: Slice;
  onZoom: (slice: Slice) => void;
  onClear: () => void;
}

function SliceLine({ page, slice, onZoom, onClear }: SliceLineProps) {
  const now = new Date();
  const { lines, errors } = foundIn(page.buckets, slice);
  return (
    <p class="aa-lg-slice tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:m-0 tw:pt-2 tw:text-[.84rem]">
      <strong class="tw:font-semibold">{`${lineTime(slice.start, now)} to ${lineTime(slice.end, now)}`}</strong>
      <span class="tw:text-muted">{`${whole(lines)} lines, ${whole(errors)} errors`}</span>
      <button type="button" class={GHOST} onClick={() => onZoom(slice)}>
        <Icon of={ZoomIn} /> Read only this time
      </button>
      <button type="button" class={GHOST} onClick={onClear}>
        <Icon of={X} /> Clear
      </button>
    </p>
  );
}

function hoverWords(page: LinesPage, place: number | null, earlier: EarlierPage | null): string {
  const bucket = place === null ? null : page.buckets[place];
  if (bucket) return barWords(bucket, new Date());
  return changeSentence(page.problems, earlier) || "drag across the chart to look at one stretch";
}

export interface StoryProps {
  page: LinesPage;
  earlier: EarlierPage | null;
  /** Whether the window runs up to now, so an error can be said to be still happening. */
  endsNow: boolean;
  narrowed: Narrowed;
  onNarrow: (narrowed: Narrowed) => void;
  onZoom: (slice: Slice) => void;
}

export function Story({ page, earlier, endsNow, narrowed, onNarrow, onZoom }: StoryProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const { totals } = page;
  const now = new Date();
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="When it went wrong">
      <div class={OV_PANEL_HEAD}>
        <h2>{totals.errors ? "When it went wrong" : "When they were written"}</h2>
        <span class="aa-lg-hover">{hoverWords(page, hovered, earlier)}</span>
      </div>
      <div class={COLUMNS}>
        <dl class={NUMBERS}>
          <div>
            <dt>Errors</dt>
            <dd class={totals.errors ? "tw:text-bad" : ""}>
              <Counted value={totals.errors} format={whole} />
            </dd>
          </div>
          <div>
            <dt>{totals.cut_short ? "Lines read" : "Lines"}</dt>
            <dd>
              <Counted value={totals.lines} format={whole} />
            </dd>
          </div>
          <div>
            <dt>Log groups</dt>
            <dd>
              <Counted value={totals.holding} format={whole} />
            </dd>
          </div>
        </dl>
        <div class="tw:min-w-0">
          <Bars
            page={page}
            slice={narrowed.slice}
            onSlice={(slice) => onNarrow({ ...narrowed, slice })}
            onHover={setHovered}
          />
          <div class="tw:flex tw:justify-between tw:mt-1 tw:mb-1.5 tw:text-muted tw:text-[.72rem] tw:font-mono">
            {axisMoments(page, AXIS_MOMENTS).map((moment) => (
              <span key={moment}>{axisWords(moment, page, now)}</span>
            ))}
          </div>
        </div>
      </div>
      <p class={`${QUIET} tw:m-0 tw:mb-1.5 tw:text-[.76rem]! tw:text-right`}>
        Errors in red; how busy the logs were, faintly behind them
        {wholeFrom(page.groups) === null ? "." : ", striped where a busy log group's weren't all read."}
      </p>
      {narrowed.slice ? (
        <SliceLine
          page={page}
          slice={narrowed.slice}
          onZoom={onZoom}
          onClear={() => onNarrow({ ...narrowed, slice: null })}
        />
      ) : null}
      {page.problems.length ? (
        <Problems
          page={page}
          earlier={earlier}
          endsNow={endsNow}
          picked={narrowed.pattern}
          onPick={(pattern) => onNarrow({ ...narrowed, pattern })}
        />
      ) : null}
    </section>
  );
}

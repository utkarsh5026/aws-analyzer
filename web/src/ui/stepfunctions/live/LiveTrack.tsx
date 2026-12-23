/**
 * The execution's time as a track: a bar per task in its lane's colour, a red tick where a try failed, a dashed line
 * where it usually ends, and the moment shown as a handle to drag (or ← → by half a second). Play and Pause sit
 * before it and Live after it.
 */

import { Pause, Play } from "lucide-preact";
import { useMemo } from "preact/hooks";
import type { LiveRun, Span } from "../../../lib/liveRun";
import { secondsWords } from "../../../lib/machinePage";
import { Icon } from "../../Icon";
import { laneStyle } from "./parts";
import type { Watch } from "./useWatch";

const KEY_SECONDS = 0.5;
const ROOM = 1.04;
const LANE_ROWS = 4;

const ROUND = [
  "aa-lx-play tw:grid tw:place-items-center tw:flex-none tw:w-8 tw:h-8 tw:p-0 tw:rounded-full tw:border",
  "tw:border-line-2 tw:bg-surface tw:text-ink tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent",
].join(" ");
const TRACK = [
  "aa-lx-track tw:relative tw:flex-1 tw:h-10 tw:cursor-ew-resize tw:touch-none tw:rounded-[4px]",
  "tw:[background:linear-gradient(var(--paper-2),var(--paper-2))_0_10px/100%_20px_no-repeat]",
].join(" ");
const BAR = "tw:absolute tw:h-1 tw:min-w-0.5 tw:rounded-xs tw:bg-[var(--lane)]";
const TICK = "aa-lx-tick tw:absolute tw:top-2.5 tw:h-5 tw:w-1 tw:-ml-0.5 tw:rounded-[1px] tw:bg-bad tw:opacity-85";
const HANDLE = [
  "tw:absolute tw:inset-y-0.5 tw:w-0.5 tw:-ml-px tw:bg-ink tw:pointer-events-none",
  "tw:before:absolute tw:before:content-[''] tw:before:-left-[5px] tw:before:top-3 tw:before:w-3 tw:before:h-3",
  "tw:before:rounded-full tw:before:bg-ink tw:before:border-2 tw:before:border-surface",
].join(" ");
const LIVE = [
  "aa-lx-live tw:inline-flex tw:items-center tw:gap-1.5 tw:flex-none tw:py-1 tw:px-3 tw:rounded-full tw:border",
  "tw:border-line-2 tw:bg-surface tw:text-ink tw:text-[.8rem] tw:font-semibold tw:cursor-pointer",
  "tw:[&_i]:w-2 tw:[&_i]:h-2 tw:[&_i]:rounded-full tw:[&_i]:bg-muted",
  "tw:[&.aa-on]:border-accent tw:[&.aa-on]:text-accent-deep tw:[&.aa-on_i]:bg-accent",
  "tw:[&.aa-back]:bg-accent tw:[&.aa-back]:border-accent tw:[&.aa-back]:text-page tw:[&.aa-back_i]:bg-page",
].join(" ");

function percent(part: number, whole: number): string {
  return `${(Math.min(part, whole) / whole) * 100}%`;
}

function Bars({ spans, live, length }: { spans: Span[]; live: number; length: number }) {
  return (
    <>
      {spans.flatMap((span) =>
        span.step.tries
          .filter((attempt) => attempt.offset <= live)
          .map((attempt) => (
            <i
              key={`${span.step.id}.${attempt.number}`}
              class={BAR}
              style={{
                ...laneStyle(span.lane ?? 0),
                top: `${10 + ((span.lane ?? 0) % LANE_ROWS) * 5}px`,
                left: percent(attempt.offset, length),
                width: percent(Math.min(live, attempt.end ?? live) - attempt.offset, length),
              }}
            />
          )),
      )}
      {spans.flatMap((span) =>
        span.step.tries
          .filter((attempt) => attempt.error && attempt.end !== null && attempt.end <= live)
          .map((attempt) => (
            <i
              key={`${span.step.id}.${attempt.number}!`}
              class={TICK}
              title={`${span.title}: ${attempt.error}`}
              style={{ left: percent(attempt.end ?? 0, length) }}
            />
          )),
      )}
    </>
  );
}

function PlayButton({ run, watch }: { run: LiveRun; watch: Watch }) {
  const isOver = run.end !== null && watch.view.value >= run.end;
  const isMoving = !isOver && (watch.isFollowing.value || watch.isPlaying.value);
  const label = isMoving ? "Pause here" : isOver ? "Play it from the start" : "Play from here";
  return (
    <button type="button" class={ROUND} aria-label={label} title={`${label} (space)`} onClick={watch.toggle}>
      <Icon of={isMoving ? Pause : Play} size={14} alone />
    </button>
  );
}

function LiveButton({ run, watch }: { run: LiveRun; watch: Watch }) {
  const hasEnded = run.end !== null;
  const isAtEnd = watch.view.value >= watch.live.value;
  const isOn = watch.isFollowing.value && !hasEnded;
  const behind = secondsWords(Math.max(0, watch.live.value - watch.view.value));
  const words = hasEnded ? (isAtEnd ? "Ended" : "To the end") : isOn ? "Live" : `Back to live, ${behind} ahead`;
  const look = isOn ? "aa-on" : hasEnded ? "" : "aa-back";
  return (
    <button type="button" class={`${LIVE} ${look}`} title="Show the newest moment (l)" onClick={watch.goLive}>
      <i aria-hidden="true" />
      {words}
    </button>
  );
}

function Track({ run, watch }: { run: LiveRun; watch: Watch }) {
  const live = watch.live.value;
  const view = watch.view.value;
  const usual = run.end === null ? run.sample.usual_seconds : null;
  const length = Math.max(0.1, live * ROOM, (usual ?? 0) * ROOM);
  const spans = useMemo(
    () => run.sections.flatMap((section) => section.spans.filter((span) => span.lane !== null)),
    [run],
  );
  const seekTo = (event: PointerEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    watch.seek(((event.clientX - box.left) / box.width) * length);
  };
  const onKey = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? -KEY_SECONDS : event.key === "ArrowRight" ? KEY_SECONDS : 0;
    if (!by) return;
    event.preventDefault();
    watch.seek(view + by);
  };
  return (
    <div
      class={TRACK}
      role="slider"
      tabIndex={0}
      aria-label="The moment shown"
      aria-valuemin={0}
      aria-valuemax={Math.round(live * 10) / 10}
      aria-valuenow={Math.round(view * 10) / 10}
      aria-valuetext={`${secondsWords(view)} after it started`}
      onKeyDown={onKey}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        seekTo(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event);
      }}
    >
      <Bars spans={spans} live={live} length={length} />
      {usual !== null ? (
        <span
          class="tw:absolute tw:inset-y-1.5 tw:border-l-2 tw:border-dashed tw:border-muted tw:opacity-65 tw:pointer-events-none"
          style={{ left: percent(usual, length) }}
        >
          <span class="tw:absolute tw:right-1.5 tw:-bottom-2 tw:text-[.68rem] tw:text-muted tw:whitespace-nowrap">
            usually ends
          </span>
        </span>
      ) : null}
      <span class={HANDLE} style={{ left: percent(view, length) }}>
        <span
          class={`tw:absolute tw:-top-2.5 tw:text-[.7rem] tw:font-medium tw:whitespace-nowrap ${view > length * 0.9 ? "tw:right-2" : "tw:left-2"}`}
        >
          {`+${secondsWords(view)}`}
        </span>
      </span>
    </div>
  );
}

export function LiveTrack(props: { run: LiveRun; watch: Watch; isFlowShown: boolean; onFold: () => void }) {
  const { run, watch, isFlowShown, onFold } = props;
  return (
    <div class="aa-lx-time tw:flex tw:items-center tw:gap-3 tw:pt-2.5 tw:px-5 tw:pb-3 tw:[&:not(:first-child)]:border-t tw:border-line">
      <PlayButton run={run} watch={watch} />
      <Track run={run} watch={watch} />
      <button
        type="button"
        class="aa-lx-hide tw:p-0 tw:border-0 tw:bg-transparent tw:text-[.8rem] tw:text-muted tw:whitespace-nowrap tw:cursor-pointer tw:hover:text-accent"
        aria-expanded={isFlowShown}
        onClick={onFold}
      >
        {isFlowShown ? "Hide the flow" : "Show the flow"}
      </button>
      <LiveButton run={run} watch={watch} />
    </div>
  );
}

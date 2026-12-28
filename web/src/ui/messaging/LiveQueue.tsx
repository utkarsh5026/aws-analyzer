/**
 * A queue right now, looked at every few seconds while its page is open: one sentence (draining and when it's empty,
 * growing, nothing taking its messages, messages that just failed), the counts, what waited and what was being worked
 * on as a chart, each moment messages failed marked on it, and where to look next: its reader's log or errors.
 */

import { Play, Square } from "lucide-preact";
import { useState } from "preact/hooks";
import type { QueueLook, QueueSample } from "../../api/messaging";
import type { DayWindow } from "../../lib/dayWindow";
import { failedMarks, type LookSpan, liveLinks, lookSpan, lookTicks, nearestLook } from "../../lib/liveQueue";
import { durationWords } from "../../lib/messagingPage";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, QUIET } from "../look";
import { BUTTON, whole } from "../overview/Parts";
import { useWidth } from "../useWidth";
import type { LiveQueueState } from "./useLiveQueue";

const HEIGHT = 170;
const LEFT = 40;
const RIGHT = 12;
const TOP = 16;
const BOTTOM = 22;
const SECOND_MS = 1000;
const TIP_HALF = 110;
const NOW_SECONDS = 3;

const DOT = [
  "aa-live-dot tw:inline-block tw:w-2 tw:h-2 tw:rounded-[50%] tw:bg-line-2 tw:[&.aa-on]:bg-ok",
  "tw:relative tw:[&.aa-on]:after:absolute tw:[&.aa-on]:after:-inset-1 tw:[&.aa-on]:after:rounded-[50%]",
  "tw:[&.aa-on]:after:bg-ok tw:[&.aa-on]:after:opacity-0",
  "tw:motion-safe:[&.aa-on]:after:[animation:aa-ping_2s_ease-out_infinite]",
].join(" ");
const HEADLINE = [
  "aa-mx-live-head tw:m-0 tw:text-[1.02rem] tw:font-semibold tw:leading-snug",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-warn]:text-warn",
].join(" ");
const COUNTS = [
  "aa-mx-live-counts tw:flex tw:flex-wrap tw:gap-x-6 tw:gap-y-1 tw:mt-3 tw:mb-1 tw:text-[.8rem]",
  "tw:[&>div]:flex tw:[&>div]:items-baseline tw:[&>div]:gap-1.5 tw:[&_dt]:text-muted tw:[&_dt]:order-2",
  "tw:[&_dd]:m-0 tw:[&_dd]:text-[1.05rem] tw:[&_dd]:font-semibold tw:[&_dd]:[font-variant-numeric:tabular-nums]",
].join(" ");
const AXIS = "tw:[&_line]:stroke-line tw:[&_text]:fill-muted tw:[&_text]:text-[11px]";
const TIP = [
  "aa-mx-tip tw:absolute tw:bottom-full tw:-translate-x-1/2 tw:z-2 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:bg-surface",
  "tw:border tw:border-line-2 tw:text-[.76rem] tw:whitespace-nowrap tw:pointer-events-none",
  "tw:shadow-[0_4px_16px_rgba(20,32,28,.12)]",
].join(" ");
const LEGEND = [
  "tw:flex tw:flex-wrap tw:gap-4 tw:mt-1.5 tw:mb-0 tw:text-[.76rem] tw:text-muted",
  "tw:[&_i]:inline-block tw:[&_i]:w-3.5 tw:[&_i]:h-0.5 tw:[&_i]:mr-1.5 tw:[&_i]:align-middle",
].join(" ");

interface Scale extends LookSpan {
  width: number;
  x: (at: string) => number;
  y: (count: number) => number;
}

function scaleOf(looks: QueueLook[], width: number): Scale {
  const span = lookSpan(looks);
  const across = Math.max(width - LEFT - RIGHT, 1);
  return {
    ...span,
    width,
    x: (at) => LEFT + ((Date.parse(at) - span.first) / (span.last - span.first || 1)) * across,
    y: (count) => TOP + (1 - count / span.top) * (HEIGHT - TOP - BOTTOM),
  };
}

function lineOf(looks: QueueLook[], scale: Scale, count: (look: QueueLook) => number): string {
  return looks.map((look, index) => `${index ? "L" : "M"}${scale.x(look.at)},${scale.y(count(look))}`).join("");
}

function Grid({ scale }: { scale: Scale }) {
  const seconds = (scale.last - scale.first) / SECOND_MS;
  return (
    <g class={AXIS}>
      {lookTicks(scale.top).map((tick) => (
        <g key={tick}>
          <line x1={LEFT} x2={scale.width - RIGHT} y1={scale.y(tick)} y2={scale.y(tick)} />
          <text x={LEFT - 6} y={scale.y(tick) + 3.5} text-anchor="end">
            {whole(tick)}
          </text>
        </g>
      ))}
      <text x={LEFT} y={HEIGHT - 5}>{`${durationWords(seconds)} ago`}</text>
      <text x={scale.width - RIGHT} y={HEIGHT - 5} text-anchor="end">
        now
      </text>
    </g>
  );
}

function Lines({ looks, scale }: { looks: QueueLook[]; scale: Scale }) {
  const [first, last] = [looks[0], looks[looks.length - 1]];
  if (!first || !last) return null;
  const waiting = lineOf(looks, scale, (look) => look.visible);
  const area = `${waiting}L${scale.x(last.at)},${scale.y(0)}L${scale.x(first.at)},${scale.y(0)}Z`;
  return (
    <>
      <path d={area} fill="color-mix(in srgb, var(--accent) 10%, transparent)" />
      <path
        d={lineOf(looks, scale, (look) => look.in_flight)}
        fill="none"
        stroke="var(--ink)"
        stroke-width="1.5"
        opacity=".45"
      />
      <path d={waiting} fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" />
      <circle cx={scale.x(last.at)} cy={scale.y(last.visible)} r="3.5" fill="var(--accent)" />
    </>
  );
}

function FailedMarks({ looks, scale }: { looks: QueueLook[]; scale: Scale }) {
  return (
    <>
      {failedMarks(looks).map((mark) => (
        <g key={mark.at} class="aa-mx-live-failed">
          <line
            x1={scale.x(mark.at)}
            x2={scale.x(mark.at)}
            y1={TOP - 2}
            y2={scale.y(0)}
            stroke="var(--bad)"
            stroke-dasharray="2 3"
          />
          <text x={scale.x(mark.at)} y={TOP - 5} text-anchor="middle" class="tw:fill-bad tw:text-[11px]">
            {`+${whole(mark.count)}`}
          </text>
        </g>
      ))}
    </>
  );
}

function Tip({ look, scale }: { look: QueueLook; scale: Scale }) {
  const x = Math.min(Math.max(scale.x(look.at), TIP_HALF), scale.width - TIP_HALF);
  const ago = (scale.last - Date.parse(look.at)) / SECOND_MS;
  return (
    <span class={TIP} style={{ left: `${x}px` }}>
      <b>{ago < NOW_SECONDS ? "Now" : `${durationWords(ago)} ago`}</b>
      {` · ${whole(look.visible)} waiting, ${whole(look.in_flight)} being worked on`}
    </span>
  );
}

function Chart({ sample }: { sample: QueueSample }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [pointedAt, setPointedAt] = useState<QueueLook | null>(null);
  const looks = sample.history;
  const scale = scaleOf(looks, width);
  const onMove = (event: PointerEvent) => {
    const across = event.clientX - (event.currentTarget as Element).getBoundingClientRect().left - LEFT;
    const share = across / Math.max(width - LEFT - RIGHT, 1);
    setPointedAt(nearestLook(looks, scale.first + share * (scale.last - scale.first)));
  };
  return (
    <div
      ref={box}
      class="aa-mx-live-chart tw:relative"
      style={{ height: `${HEIGHT}px` }}
      role="img"
      aria-label={`Messages waiting over the last ${durationWords((scale.last - scale.first) / SECOND_MS)}, ${whole(sample.visible)} now`}
      onPointerMove={onMove}
      onPointerLeave={() => setPointedAt(null)}
    >
      {width ? (
        <svg width={width} height={HEIGHT} class="tw:block" aria-hidden="true">
          <Grid scale={scale} />
          <Lines looks={looks} scale={scale} />
          <FailedMarks looks={looks} scale={scale} />
          {pointedAt ? (
            <line
              x1={scale.x(pointedAt.at)}
              x2={scale.x(pointedAt.at)}
              y1={TOP}
              y2={scale.y(0)}
              stroke="var(--line-2)"
            />
          ) : null}
        </svg>
      ) : null}
      {pointedAt && width ? <Tip look={pointedAt} scale={scale} /> : null}
    </div>
  );
}

function Counts({ sample }: { sample: QueueSample }) {
  const counts: [string, string][] = [
    ["waiting", whole(sample.visible)],
    ["being worked on", whole(sample.in_flight)],
  ];
  if (sample.delayed) counts.push(["delayed", whole(sample.delayed)]);
  if (sample.oldest_s !== null) counts.push(["the oldest one's age", durationWords(sample.oldest_s)]);
  if (sample.dead !== null) counts.push([`in ${sample.dead_letter_queue}`, whole(sample.dead)]);
  return (
    <dl class={COUNTS}>
      {counts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Legend({ hasFailed }: { hasFailed: boolean }) {
  return (
    <p class={LEGEND}>
      <span>
        <i class="tw:bg-accent" />
        Waiting
      </span>
      <span>
        <i class="tw:bg-ink tw:opacity-45" />
        Being worked on
      </span>
      {hasFailed ? (
        <span>
          <i class="tw:bg-bad" />
          Failed for good
        </span>
      ) : null}
      <span class="tw:ml-auto">SQS's counts are approximate, and can lag by up to a minute</span>
    </p>
  );
}

function Now({ sample, days }: { sample: QueueSample; days: DayWindow }) {
  const { story } = sample;
  return (
    <>
      <div class="tw:flex tw:flex-wrap tw:items-start tw:gap-3">
        <div class="tw:flex-1 tw:min-w-[280px]" aria-live="polite">
          <p class={`${HEADLINE}${story.tone ? ` aa-tone-${story.tone}` : ""}`}>{story.headline}</p>
          <p class="aa-mx-live-detail tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.86rem]">{story.detail}</p>
        </div>
        <div class="tw:flex tw:flex-wrap tw:gap-2">
          {liveLinks(sample, days).map((link) => (
            <a key={link.href} class={BUTTON} href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      </div>
      <Counts sample={sample} />
      <Chart sample={sample} />
      <Legend hasFailed={failedMarks(sample.history).length > 0} />
    </>
  );
}

/** The Right now panel, over what useLiveQueue follows. */
export function LiveQueue({ live, days }: { live: LiveQueueState; days: DayWindow }) {
  const { sample, isFollowing, note, ended, toggle } = live;
  return (
    <section class={`${OV_PANEL} aa-mx-live ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Right now">
      <div class="tw:flex tw:items-center tw:gap-2.5 tw:mb-2">
        <i class={`${DOT}${isFollowing ? " aa-on" : ""}`} />
        <h2 class="tw:m-0 tw:text-[.92rem] tw:font-semibold">{isFollowing ? "Right now" : "Stopped"}</h2>
        <span class={QUIET}>{isFollowing ? "looking every 5 seconds" : ended}</span>
        <button type="button" class={`${GHOST} tw:ml-auto`} onClick={toggle}>
          <Icon of={isFollowing ? Square : Play} />
          {isFollowing ? "Stop" : "Look again"}
        </button>
      </div>
      {note ? <p class={`${B_NOTE} aa-b-warn`}>{note}</p> : null}
      {sample ? <Now sample={sample} days={days} /> : null}
      {!sample && !note && isFollowing ? <p class={`${QUIET} tw:m-0`}>Taking the first look…</p> : null}
    </section>
  );
}

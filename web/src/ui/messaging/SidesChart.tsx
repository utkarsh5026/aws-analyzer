/**
 * A queue's, topic's or rule's days: two bars a day on one axis, what came in (or was published, or matched) in the
 * accent beside what came of it, fainter when it was handled and red when it failed. Pointing at a day says it in
 * words. Drawn as boxes, no chart library; nothing without at least two days.
 */

import { useState } from "preact/hooks";
import type { DaySides, ThingStory } from "../../api/messaging";
import { axisTicks, niceTop, shortDate } from "../../lib/overviewCharts";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { OV_ENTER } from "../look";
import { whole } from "../overview/Parts";

const HEIGHT = 120;
const PERCENT = 100;
const MOST_LABELS = 4;
const THOUSAND = 1000;
const ISO_DATE = 10;
const HANDLED = "color-mix(in srgb, var(--accent) 38%, var(--paper-2))";
const TIP = [
  "aa-mx-tip tw:absolute tw:bottom-full tw:left-1/2 tw:-translate-x-1/2 tw:mb-1 tw:z-2 tw:py-1.5 tw:px-2.5",
  "tw:rounded-lg tw:bg-surface tw:border tw:border-line-2 tw:text-[.76rem] tw:whitespace-nowrap tw:pointer-events-none",
  "tw:shadow-[0_4px_16px_rgba(43,38,34,.12)]",
].join(" ");
const BAR = [
  "tw:block tw:flex-1 tw:min-w-0 tw:max-w-[11px] tw:rounded-t-[2px] tw:origin-bottom",
  "tw:motion-safe:[animation:aa-grow-up_.6s_both]",
].join(" ");

interface Look {
  story: ThingStory;
  top: number;
}

function colours(story: ThingStory): [string, string] {
  return ["var(--accent)", story.second_is_bad ? "var(--bad)" : HANDLED];
}

/** 'Dec 24' for a day's midnight as the server sends it. */
function dayLabel(day: DaySides): string {
  return shortDate(day.day.slice(0, ISO_DATE));
}

function dayWords(day: DaySides, story: ThingStory): string {
  return `${whole(day.first)} ${story.first.toLowerCase()}, ${whole(day.second)} ${story.second.toLowerCase()}`;
}

function Day({ day, story, top, index }: Look & { day: DaySides; index: number }) {
  const [isOver, setOver] = useState(false);
  const [first, second] = colours(story);
  const height = (value: number) => `${(value / top) * PERCENT}%`;
  const delay = `${index * 30}ms`;
  return (
    <div
      class="aa-mx-day tw:relative tw:flex tw:flex-1 tw:justify-center tw:items-end tw:gap-px tw:h-full tw:min-w-0"
      role="img"
      aria-label={`${dayLabel(day)}: ${dayWords(day, story)}`}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      <i class={BAR} style={{ height: height(day.first), background: first, animationDelay: delay }} />
      <i class={BAR} style={{ height: height(day.second), background: second, animationDelay: delay }} />
      {isOver ? (
        <span class={TIP}>
          <b>{dayLabel(day)}</b>
          {` · ${dayWords(day, story)}`}
        </span>
      ) : null}
    </div>
  );
}

function tickWords(value: number): string {
  return value >= THOUSAND ? `${Number((value / THOUSAND).toFixed(1))}k` : String(value);
}

function Axis({ top }: { top: number }) {
  return (
    <div class="tw:relative tw:w-7 tw:flex-none tw:text-[11px] tw:text-muted" style={{ height: `${HEIGHT}px` }}>
      {axisTicks(top).map((tick) => (
        <span
          key={tick}
          class="tw:absolute tw:right-0 tw:translate-y-1/2"
          style={{ bottom: `${(tick / top) * PERCENT}%` }}
        >
          {tickWords(tick)}
        </span>
      ))}
    </div>
  );
}

function Days({ story, top }: Look) {
  const { daily } = story;
  const every = Math.ceil(daily.length / MOST_LABELS);
  return (
    <div class="tw:flex-1 tw:min-w-0">
      <div class="tw:relative" style={{ height: `${HEIGHT}px` }}>
        {axisTicks(top).map((tick) => (
          <i
            key={tick}
            class="tw:absolute tw:inset-x-0 tw:h-px tw:bg-line"
            style={{ bottom: `${(tick / top) * PERCENT}%` }}
          />
        ))}
        <div class="tw:relative tw:flex tw:h-full">
          {daily.map((day, index) => (
            <Day key={day.day} day={day} story={story} top={top} index={index} />
          ))}
        </div>
      </div>
      <div class="tw:flex tw:mt-1.5 tw:text-[11px] tw:text-muted">
        {daily.map((day, index) => (
          <span key={day.day} class="tw:flex tw:flex-1 tw:min-w-0 tw:justify-center tw:whitespace-nowrap">
            {(daily.length - 1 - index) % every === 0 ? dayLabel(day) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The panel with the days and a legend naming the two bars. */
export function SidesChart({ story }: { story: ThingStory }) {
  const { daily } = story;
  const highest = Math.max(0, ...daily.flatMap((day) => [day.first, day.second]));
  if (daily.length < 2 || !highest) return null;
  const top = niceTop(highest);
  const [first, second] = colours(story);
  return (
    <section class={`${PANEL} aa-mx-days ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="A day at a time">
      <div class={PANEL_HEAD}>
        <h2>A day at a time</h2>
        <span>UTC days</span>
      </div>
      <div class="tw:flex tw:gap-2">
        <Axis top={top} />
        <Days story={story} top={top} />
      </div>
      <p class="tw:flex tw:gap-4 tw:mt-2 tw:mb-0 tw:text-[.76rem] tw:text-muted">
        {[
          [first, story.first],
          [second, story.second],
        ].map(([colour, label]) => (
          <span key={label} class="tw:inline-flex tw:items-center tw:gap-1.5">
            <i class="tw:w-2 tw:h-2 tw:rounded-[2px]" style={{ background: colour }} />
            {label}
          </span>
        ))}
      </p>
    </section>
  );
}

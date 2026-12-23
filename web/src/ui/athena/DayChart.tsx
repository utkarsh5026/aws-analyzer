/**
 * What queries cost a day: a bar per day, its parts the costliest kinds of query (the first in the accent, the rest
 * fainter), with a red mark under a day when queries failed, and a tooltip that says the day in words. Drawn as boxes,
 * no chart library.
 */

import { useState } from "preact/hooks";
import type { AthenaDay, AthenaPage } from "../../api/athena";
import { monthlyMoney } from "../../lib/functionList";
import { axisTicks, niceTop, shortDate } from "../../lib/overviewCharts";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { OV_ENTER, QUIET } from "../look";
import { partColour } from "../overview/Parts";
import { SqlText } from "./parts";

const HEIGHT = 168;
const PERCENT = 100;
const MOST_LABELS = 10;
const LEGEND_KINDS = 3;
const CENTS = 100;

const BAR = [
  "aa-at-day tw:relative tw:flex tw:flex-col-reverse tw:flex-1 tw:min-w-0 tw:h-full tw:max-w-[64px]",
  "tw:[&>i]:block tw:[&>i]:w-full tw:[&>i]:origin-bottom tw:motion-safe:[&>i]:[animation:aa-grow-up_.6s_both]",
].join(" ");
const TIP = [
  "aa-at-tip tw:absolute tw:bottom-full tw:left-1/2 tw:-translate-x-1/2 tw:mb-1.5 tw:z-2 tw:py-1.5 tw:px-2.5",
  "tw:rounded-lg tw:bg-surface tw:border tw:border-line-2 tw:text-[.78rem] tw:whitespace-nowrap tw:pointer-events-none",
  "tw:shadow-[0_4px_16px_rgba(43,38,34,.12)]",
].join(" ");

function restOf(day: AthenaDay): number {
  return Math.max(0, day.cost - day.by_kind.reduce((sum, cost) => sum + cost, 0));
}

function dayWords(day: AthenaDay): string {
  const failed = day.failed ? `, ${day.failed} failed` : "";
  return `${day.queries} ${day.queries === 1 ? "query" : "queries"}${failed}, ${monthlyMoney(day.cost)}`;
}

function Day({ day, top, index, picked }: { day: AthenaDay; top: number; index: number; picked: number | null }) {
  const [isOver, setOver] = useState(false);
  const parts = [...day.by_kind, restOf(day)];
  const fades = (kind: number) => picked !== null && kind !== picked;
  return (
    <div
      class={BAR}
      role="img"
      aria-label={`${shortDate(day.day)}: ${dayWords(day)}`}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      {parts.map((cost, kind) => (
        <i
          key={kind}
          style={{
            height: `${(cost / top) * PERCENT}%`,
            background: partColour(kind),
            opacity: fades(kind) ? 0.3 : 1,
            animationDelay: `${index * 30}ms`,
          }}
        />
      ))}
      {isOver ? (
        <span class={TIP}>
          <b>{shortDate(day.day)}</b>
          {` · ${dayWords(day)}`}
        </span>
      ) : null}
    </div>
  );
}

function tickLabel(value: number): string {
  return value >= 1 || value === 0 ? `$${value}` : `${Number((value * CENTS).toFixed(1))}¢`;
}

function Labels({ days }: { days: AthenaDay[] }) {
  const every = Math.ceil(days.length / MOST_LABELS);
  const isShown = (index: number) => (days.length - 1 - index) % every === 0;
  return (
    <div class="tw:flex tw:justify-around tw:gap-1.5 tw:mt-1.5 tw:text-[11px] tw:text-muted">
      {days.map((day, index) => (
        <span key={day.day} class="tw:flex-1 tw:min-w-0 tw:max-w-[64px] tw:text-center tw:whitespace-nowrap">
          {isShown(index) ? shortDate(day.day) : ""}
          <b class="tw:block tw:h-3.5 tw:text-bad tw:font-semibold">{day.failed ? `${day.failed} failed` : ""}</b>
        </span>
      ))}
    </div>
  );
}

function Legend({ page }: { page: AthenaPage }) {
  const shown = page.kinds.slice(0, LEGEND_KINDS).filter((kind) => kind.cost > 0);
  return (
    <ul class="tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:mt-2 tw:p-0 tw:list-none tw:text-[.76rem]">
      {shown.map((kind, index) => (
        <li key={kind.last_id} class="tw:flex tw:items-center tw:gap-2 tw:min-w-0">
          <i class="tw:flex-none tw:w-2 tw:h-2 tw:rounded-[2px]" style={{ background: partColour(index) }} />
          <span class="tw:font-mono tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
            <SqlText sql={kind.sql.replace(/\s+/g, " ")} />
          </span>
          <span class="tw:ml-auto tw:text-muted tw:whitespace-nowrap">{monthlyMoney(kind.cost)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The bill a day at a time, split by kind of query; `picked` keeps one kind in full colour. */
export function DayChart({
  page,
  picked = null,
  step = 2,
}: {
  page: AthenaPage;
  picked?: number | null;
  step?: number;
}) {
  const highest = Math.max(0, ...page.daily.map((day) => day.cost));
  const top = highest > 1 ? niceTop(highest) : highest * 1.15;
  if (!highest) {
    return (
      <section class={`${PANEL} aa-at-days ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label="Cost a day">
        <p class={`${QUIET} tw:m-0`}>No query scanned data in this window, so there's no bill to draw.</p>
      </section>
    );
  }
  return (
    <section class={`${PANEL} aa-at-days ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label="Cost a day">
      <div class={PANEL_HEAD}>
        <h2>What queries cost a day</h2>
        <span>each colour is one kind of query · the last day is still going</span>
      </div>
      <div class="tw:flex tw:gap-2.5">
        <div class="tw:relative tw:w-8 tw:text-[11px] tw:text-muted" style={{ height: `${HEIGHT}px` }}>
          {axisTicks(top).map((tick) => (
            <span
              key={tick}
              class="tw:absolute tw:right-0 tw:translate-y-1/2"
              style={{ bottom: `${(tick / top) * PERCENT}%` }}
            >
              {tickLabel(tick)}
            </span>
          ))}
        </div>
        <div class="tw:flex-1 tw:min-w-0">
          <div class="tw:relative" style={{ height: `${HEIGHT}px` }}>
            {axisTicks(top).map((tick) => (
              <i
                key={tick}
                class="tw:absolute tw:inset-x-0 tw:h-px tw:bg-line"
                style={{ bottom: `${(tick / top) * PERCENT}%` }}
              />
            ))}
            <div class="tw:relative tw:flex tw:justify-around tw:gap-1.5 tw:h-full">
              {page.daily.map((day, index) => (
                <Day key={day.day} day={day} top={top} index={index} picked={picked} />
              ))}
            </div>
          </div>
          <Labels days={page.daily} />
        </div>
      </div>
      {picked === null ? <Legend page={page} /> : null}
    </section>
  );
}

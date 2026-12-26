/**
 * What a database could run out of, as one strip of limits and the chart of the one picked. Each limit says how much of
 * it is used, and is a link that puts it in the chart (look=), an hour at a time: a line per instance, under the ceiling
 * when they come near it.
 */

import { useState } from "preact/hooks";
import type { DatabasePage, Limit } from "../../api/rds";
import { dayTicks, momentWords } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { amountWords, axisOf, ceilingOf, databasePage, type Line, linePath, linesOf } from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Counted, METER, METER_FILL, STRIP, Stat } from "../overview/Parts";
import { useWidth } from "../useWidth";

const HEIGHT = 230;
const LEFT = 62;
const RIGHT = 10;
const TOP = 12;
const BOTTOM = 26;
const TICKS = 4;
const FULL = 100;
const TIP = [
  "aa-ov-tip tw:absolute tw:top-0 tw:pointer-events-none tw:bg-ink tw:text-surface tw:rounded-lg tw:py-1.5 tw:px-2.5",
  "tw:text-[.78rem] tw:leading-[1.45] tw:whitespace-nowrap tw:-translate-x-1/2",
  "tw:shadow-[0_6px_20px_rgba(43,38,34,.18)] tw:[&_strong]:block",
].join(" ");
const AXIS =
  "tw:[&_text]:fill-muted tw:[&_text]:text-[11px] tw:[&_line]:stroke-line tw:[&_line]:[stroke-dasharray:2_4]";
const DRAW = "tw:[stroke-dasharray:1] tw:motion-safe:[animation:aa-draw_1.2s_cubic-bezier(.2,.7,.2,1)_both]";
const LIMIT_LINK = [
  "aa-db-limit tw:block tw:relative tw:pt-3 tw:px-4 tw:pb-3 tw:min-w-0 tw:text-ink tw:no-underline tw:[&+&]:border-l",
  "tw:[&+&]:border-line tw:motion-safe:[transition:background-color_.15s] tw:hover:bg-paper tw:hover:text-ink",
  "tw:[&.aa-on]:bg-paper tw:[&.aa-on]:shadow-[inset_0_-2px_0_var(--accent)]",
].join(" ");
const COLOURS = [
  "var(--accent)",
  "var(--muted)",
  "color-mix(in srgb, var(--accent) 45%, var(--muted))",
  "var(--line-2)",
];

function colourOf(place: number): string {
  return COLOURS[Math.min(place, COLOURS.length - 1)] as string;
}

function LimitCell({ page, limit, isOn }: { page: DatabasePage; limit: Limit; isOn: boolean }) {
  const isOff = limit.tone !== "ok";
  return (
    <a
      class={`${LIMIT_LINK}${isOn ? " aa-on" : ""} aa-tone-${limit.tone}`}
      href={databasePage(page.database.ref, "", { look: limit.key })}
      aria-current={isOn ? "true" : undefined}
      title={`Show its ${limit.label.toLowerCase()} hour by hour`}
    >
      <span class="tw:block tw:text-[.76rem] tw:text-muted">{limit.label}</span>
      <span
        class={`tw:block tw:mt-px tw:text-[1.3rem] tw:font-semibold tw:[font-variant-numeric:tabular-nums]${isOff ? " tw:text-bad" : " tw:text-ink"}`}
      >
        <Counted value={limit.share} format={shareWords} />
        <small class="tw:ml-1.5 tw:text-[.76rem] tw:font-normal tw:text-muted">used</small>
      </span>
      <span class={`${METER} tw:block tw:mt-2!`} aria-hidden="true">
        <i
          class={`${METER_FILL}${isOff ? " tw:bg-bad!" : " tw:bg-line-2!"}`}
          style={{ width: `${limit.share * FULL}%` }}
        />
      </span>
      <span class="tw:block tw:mt-2 tw:text-[.76rem] tw:leading-snug tw:text-muted">
        {page.members.length > 1 ? `${limit.member}: ${limit.says}` : limit.says}
      </span>
    </a>
  );
}

/** Every limit with how much of it is used, the picked one marked, and the cost. */
export function LimitStrip({ page, shown }: { page: DatabasePage; shown: Limit | undefined }) {
  const monthly = page.cost.reduce((sum, part) => sum + part.monthly, 0);
  return (
    <div class={`${STRIP} aa-db-limits ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {page.limits.map((limit) => (
        <LimitCell key={limit.key} page={page} limit={limit} isOn={limit.key === shown?.key} />
      ))}
      <dl class="tw:m-0 tw:[&:not(:first-child)]:border-l tw:border-line">
        <Stat label="Cost a month">
          <dd>
            {page.cost.length ? <Counted value={monthly} format={monthlyMoney} /> : "—"}
            <small>{page.cost.length ? "estimate" : "not known"}</small>
          </dd>
        </Stat>
      </dl>
    </div>
  );
}

interface PlotProps {
  page: DatabasePage;
  limit: Limit;
  lines: Line[];
  width: number;
}

function Pointed({ limit, lines, index, x }: { limit: Limit; lines: Line[]; index: number; x: number }) {
  const hour = lines[0]?.member.hours[index];
  if (!hour) return null;
  return (
    <div class={TIP} style={{ left: `${x}px` }}>
      <strong>{momentWords(hour.time)}</strong>
      {lines.map(({ member, values }) => (
        <span key={member.name} class="tw:block">
          {`${lines.length > 1 ? `${member.name}: ` : ""}${amountWords(values[index] ?? null, limit.key)}`}
        </span>
      ))}
    </div>
  );
}

function Plot({ page, limit, lines, width }: PlotProps) {
  const [pointed, setPointed] = useState<number | null>(null);
  const hours = lines[0]?.member.hours ?? [];
  const ceilings = lines.map(({ member }) => ceilingOf(limit.key, page, member) ?? 0);
  const { top, ceiling } = axisOf(lines, Math.max(...ceilings) || null);
  const step = (width - LEFT - RIGHT) / hours.length;
  const x = (index: number) => LEFT + (index + 0.5) * step;
  const y = (value: number) => TOP + (1 - value / top) * (HEIGHT - TOP - BOTTOM);
  const ticks = Array.from({ length: TICKS + 1 }, (_, place) => ((ceiling ?? top) / TICKS) * place);
  const pointAt = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = Math.floor((event.clientX - box.left - LEFT) / step);
    setPointed(Math.min(Math.max(place, 0), hours.length - 1));
  };
  return (
    <>
      <svg
        width={width}
        height={HEIGHT}
        class="tw:block tw:overflow-visible"
        role="img"
        aria-label={`${limit.label}, each hour over ${page.days} days: ${limit.says}`}
        onPointerMove={pointAt}
        onPointerLeave={() => setPointed(null)}
      >
        <g class={AXIS}>
          {ticks.map((value) => (
            <g key={value}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} />
              <text x={LEFT - 6} y={y(value) + 4} text-anchor="end">
                {amountWords(value, limit.key)}
              </text>
            </g>
          ))}
          {dayTicks(hours).map((tick) => (
            <text key={tick.index} x={x(tick.index)} y={HEIGHT - 6} text-anchor="middle">
              {tick.label}
            </text>
          ))}
        </g>
        {ceiling === null ? null : (
          <line
            class="aa-db-ceiling tw:stroke-bad"
            stroke-width="1.5"
            x1={LEFT}
            x2={width - RIGHT}
            y1={y(ceiling)}
            y2={y(ceiling)}
          />
        )}
        {lines.map(({ member, values }, place) => (
          <path
            key={`${limit.key}-${member.name}`}
            d={linePath(values, x, y)}
            pathLength={1}
            fill="none"
            stroke={colourOf(place)}
            stroke-width="2"
            class={DRAW}
          />
        ))}
        {pointed === null ? null : (
          <line class="tw:stroke-line-2" x1={x(pointed)} x2={x(pointed)} y1={TOP} y2={HEIGHT - BOTTOM} />
        )}
      </svg>
      {pointed === null ? null : <Pointed limit={limit} lines={lines} index={pointed} x={x(pointed)} />}
    </>
  );
}

const TITLES: Record<string, string> = {
  storage: "How full its disk is",
  connections: "Connections open at once",
  memory: "Memory in use",
  capacity: "Capacity it scaled to",
  cpu: "How busy its CPU is",
  speed: "Reads and writes a second",
};

/** The picked limit hour by hour, or why there's nothing to draw. */
export function LimitChart({ page, limit }: { page: DatabasePage; limit: Limit | undefined }) {
  const [box, width] = useWidth<HTMLDivElement>();
  if (!limit) {
    const why = page.database.is_stopped
      ? "a stopped database has none"
      : "it may be new, or its numbers couldn't be read";
    return <p class={QUIET}>{`CloudWatch has no numbers for it: ${why}.`}</p>;
  }
  const lines = linesOf(page, limit.key);
  return (
    <section class={`${OV_PANEL} aa-db-chart ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label={TITLES[limit.key]}>
      <div class={OV_PANEL_HEAD}>
        <h2>{TITLES[limit.key]}</h2>
        <span class="tw:flex tw:gap-4">
          {lines.length > 1
            ? lines.map(({ member }, place) => (
                <span key={member.name} class="tw:inline-flex tw:items-center tw:gap-1.5">
                  <i class="tw:w-3.5 tw:h-[3px] tw:rounded-sm" style={{ background: colourOf(place) }} />
                  {`${member.name}${member.is_writer ? " (writer)" : ""}`}
                </span>
              ))
            : null}
          <span>{`each hour, ${page.days} days`}</span>
        </span>
      </div>
      <div ref={box} class="tw:relative tw:mt-2">
        {width > 0 ? (
          <Plot page={page} limit={limit} lines={lines} width={width} />
        ) : (
          <div style={{ height: `${HEIGHT}px` }} />
        )}
      </div>
    </section>
  );
}

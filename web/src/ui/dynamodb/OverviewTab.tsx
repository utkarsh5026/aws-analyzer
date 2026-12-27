/**
 * A DynamoDB table's Overview: the verdict with a button to its items, its numbers in one strip, a box that takes what you want from it in plain words (AskForQuery), the ways its items can
 * be asked for (its own key, then each index, each a link to those items), and what to fix, beside its traffic by the
 * hour, how it's set up and what it costs.
 */

import { ArrowRight, KeyRound } from "lucide-preact";
import type { AccessPath, TablePage, TableUsage } from "../../api/dynamodb";
import { countWords } from "../../lib/apiPage";
import { type DayWindow, isUsual, lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import {
  capacityUsed,
  DAY_LIMITS,
  drawnUnits,
  itemsRoute,
  NO_QUERY,
  pathName,
  pathUseWords,
  pathWords,
  tableLabelFor,
  tablePageForAction,
  tableVerdictLinks,
  unitsWords,
} from "../../lib/tablePage";
import { Icon } from "../Icon";
import { Sparkline } from "../lambda/OverviewCharts";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PILL } from "../look";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { AskForQuery } from "./AskForQuery";
import { OverviewSide } from "./OverviewSide";

const PERCENT = 100;
const NEARLY_FULL = 0.8;

const PATH = [
  "aa-ddb-path tw:grid tw:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_auto] tw:gap-x-5 tw:items-center tw:py-3 tw:px-1",
  "tw:[&+&]:border-t tw:[&+&]:border-line tw:no-underline tw:text-ink",
].join(" ");
const KEY_CHIP = [
  "aa-ddb-key tw:inline-flex tw:items-center tw:gap-1 tw:py-0.5 tw:px-2 tw:border tw:rounded-md tw:font-mono",
  "tw:text-[.8rem] tw:whitespace-nowrap",
].join(" ");
const PARTITION_CHIP = `${KEY_CHIP} tw:border-accent tw:bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]`;
const SORT_CHIP = `${KEY_CHIP} tw:border-line-2 tw:bg-paper`;

function UnitsStat({ label, units, hourly }: { label: string; units: number; hourly: number[] }) {
  return (
    <Stat label={label}>
      <dd>
        <Counted value={units} format={unitsWords} />
        <small>units</small>
      </dd>
      {hourly.length > 1 ? <Sparkline values={drawnUnits(hourly)} /> : null}
    </Stat>
  );
}

function CapacityStat({ usage }: { usage: TableUsage }) {
  const used = capacityUsed(usage);
  if (used === null) return null;
  const isTight = used >= NEARLY_FULL;
  return (
    <Stat label="Peak use" tone={isTight ? "warn" : ""}>
      <dd>
        <Counted value={used * PERCENT} format={(value) => `${Math.round(value)}%`} />
        <small>of capacity</small>
      </dd>
      <div class={METER} aria-hidden="true">
        <i class={METER_FILL} style={{ width: `${Math.min(PERCENT, Math.max(2, used * PERCENT))}%` }} />
      </div>
    </Stat>
  );
}

function UsageStats({ usage, during }: { usage: TableUsage | null; during: string }) {
  if (!usage) return null;
  const throttled = usage.read_throttles + usage.write_throttles;
  return (
    <>
      <UnitsStat label={`Read, ${during}`} units={usage.read_units} hourly={usage.hourly_reads} />
      <UnitsStat label={`Written, ${during}`} units={usage.write_units} hourly={usage.hourly_writes} />
      <CapacityStat usage={usage} />
      <Stat label="Throttled requests" tone={throttled ? "bad" : ""}>
        <dd>
          <Counted value={throttled} format={(value) => countWords(Math.round(value))} />
        </dd>
      </Stat>
    </>
  );
}

function Strip({ page }: { page: TablePage }) {
  const { items, size_bytes: size, average_item_bytes: average } = page.table;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Items">
        <dd title="DynamoDB's own count, refreshed about every 6 hours">
          {items === null ? "—" : <Counted value={items} format={(value) => countWords(Math.round(value))} />}
          <small>{size ? humanSize(size) : "estimate"}</small>
        </dd>
        {average ? <span class="tw:text-muted tw:text-[.76rem]">{`${humanSize(average)} each`}</span> : null}
      </Stat>
      <UsageStats
        usage={page.usage}
        during={isUsual(page, DAY_LIMITS) ? "last 24 h" : lastDays(page).replace(/^the /, "")}
      />
      <Stat label="Cost a month">
        <dd>
          <Counted value={page.monthly} format={monthlyMoney} />
          <small>estimate</small>
        </dd>
      </Stat>
    </dl>
  );
}

function pathFacts(path: AccessPath, days: DayWindow): string {
  const held = path.items === null ? "" : `about ${countWords(path.items)} item${path.items === 1 ? "" : "s"}`;
  const size = path.size_bytes ? humanSize(path.size_bytes) : "";
  return [path.kind, path.projection, held, size, path.capacity, pathUseWords(path, days)].filter(Boolean).join(" · ");
}

function PathRow({ table, path, days }: { table: string; path: AccessPath; days: DayWindow }) {
  return (
    <li class={PATH}>
      <div class="tw:min-w-0">
        <strong class="tw:block tw:text-[.92rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
          {pathName(path)}
          {path.state ? <span class={`${PILL} aa-tone-warn tw:ml-2`}>{path.state}</span> : null}
          {path.throttles ? (
            <span class={`${PILL} aa-tone-bad tw:ml-2`}>{`${countWords(path.throttles)} throttled`}</span>
          ) : null}
        </strong>
        <span class="tw:text-muted tw:text-[.78rem]">{pathFacts(path, days)}</span>
      </div>
      <div class="tw:min-w-0">
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-1.5">
          <span class={PARTITION_CHIP} title={`Partition key, a ${path.partition_type}`}>
            <Icon of={KeyRound} size={12} />
            {path.partition_key}
          </span>
          {path.sort_key ? (
            <>
              <span class="tw:text-muted tw:text-[.76rem]">then by</span>
              <span class={SORT_CHIP} title={`Sort key, a ${path.sort_type}`}>
                {path.sort_key}
              </span>
            </>
          ) : null}
        </div>
        <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.82rem]">{pathWords(path)}</p>
      </div>
      <a
        class="tw:inline-flex tw:items-center tw:gap-1 tw:text-[.84rem] tw:font-medium tw:whitespace-nowrap"
        href={itemsRoute(table, { ...NO_QUERY, index: path.index })}
        aria-label={`Browse items on ${pathName(path)}`}
      >
        Browse
        <Icon of={ArrowRight} size={13} />
      </a>
    </li>
  );
}

function Paths({ page }: { page: TablePage }) {
  const indexes = page.paths.length - 1;
  return (
    <section class={`${OV_PANEL} aa-ddb-paths ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Asking for items">
      <div class={OV_PANEL_HEAD}>
        <h2>How you can ask it for items</h2>
        <span>{indexes ? `its key and ${indexes} index${indexes === 1 ? "" : "es"}` : "by its key only"}</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.paths.map((path) => (
          <PathRow key={path.index} table={page.table.name} path={path} days={page} />
        ))}
      </ul>
    </section>
  );
}

/** The Overview, from the page read once. */
export function OverviewTab({ page, offered }: { page: TablePage; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={tableVerdictLinks(page)}
      />
      <Strip page={page} />
      {Object.entries(page.errors).map(([part, code]) => (
        <p key={part} class={`${B_NOTE} aa-b-warn`}>
          {`Its ${part} couldn't be read (${code}): README lists the read-only permissions.`}
        </p>
      ))}
      <AskForQuery page={page} />
      <Paths page={page} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: every check passed."
          pageFor={tablePageForAction}
          labelFor={tableLabelFor}
          offered={offered}
        />
        <OverviewSide page={page} />
      </div>
    </>
  );
}

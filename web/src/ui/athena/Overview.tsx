/**
 * Athena's Overview: the verdict in one sentence with where to go next, the numbers in one strip, what queries cost a
 * day by kind of query, then what to fix, numbered, beside what each workgroup spends and lets a query scan, where the
 * bill goes and how the crawlers stand.
 */

import { Fragment } from "preact";
import type { AthenaPage, ListedWorkgroup } from "../../api/athena";
import { changedAgo } from "../../lib/ago";
import {
  athenaLabelFor,
  athenaPage,
  athenaPageForAction,
  COSTS_TAB,
  CRAWLERS_TAB,
  QUERIES_TAB,
  verdictLinks,
} from "../../lib/athenaPage";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import {
  COST_BAR,
  COST_ROWS,
  Counted,
  Fixes,
  GROW_RIGHT,
  METER,
  METER_FILL,
  partColour,
  STRIP,
  Stat,
  VerdictPanel,
  whole,
} from "../overview/Parts";
import { DayChart } from "./DayChart";
import { Pill } from "./parts";

const PERCENT = 100;
const BILL_PARTS = 3;
const SMALLEST_PART = 0.005;

interface TabProps {
  page: AthenaPage;
  /** The window's options, which every link on the page keeps. */
  window: Record<string, string>;
  offered: Set<string>;
}

function Strip({ page }: { page: AthenaPage }) {
  const { totals } = page;
  const failed = totals.failed ?? 0;
  const share = totals.queries ? failed / totals.queries : 0;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Queries">
        <dd>
          {totals.queries === null ? "—" : <Counted value={totals.queries} format={whole} />}
          <small>{totals.scanned === null ? "not read" : `${humanSize(totals.scanned)} scanned`}</small>
        </dd>
      </Stat>
      <Stat label="Failed" tone={page.verdicts.failures?.tone === "bad" ? "bad" : ""}>
        <dd>
          {totals.failed === null ? "—" : <Counted value={failed} format={whole} />}
          <small>{failed ? `${Math.round(share * PERCENT)}% of them` : ""}</small>
        </dd>
        {failed ? (
          <div class={METER} aria-hidden="true">
            <i class={`${METER_FILL} tw:bg-bad!`} style={{ width: `${Math.max(2, share * PERCENT)}%` }} />
          </div>
        ) : null}
      </Stat>
      <Stat label="Cost">
        <dd>
          {totals.cost === null ? "—" : <Counted value={totals.cost} format={monthlyMoney} />}
          <small>{totals.monthly === null ? "" : `${monthlyMoney(totals.monthly)} a month`}</small>
        </dd>
      </Stat>
      <Stat label="Tables" tone={totals.broken_tables ? "bad" : ""}>
        <dd>
          {totals.tables === null ? "—" : <Counted value={totals.broken_tables || totals.tables} format={whole} />}
          <small>
            {totals.broken_tables
              ? `of ${totals.tables} answer nothing`
              : `in ${totals.databases ?? 0} database${totals.databases === 1 ? "" : "s"}`}
          </small>
        </dd>
      </Stat>
      <Stat label="Crawlers" tone={totals.stuck_crawlers ? "warn" : ""}>
        <dd>
          {totals.crawlers === null ? "—" : <Counted value={totals.stuck_crawlers || totals.crawlers} format={whole} />}
          <small>{totals.stuck_crawlers ? `of ${totals.crawlers} need a look` : ""}</small>
        </dd>
      </Stat>
    </dl>
  );
}

/** What a workgroup lets one query scan, in words. */
export function limitWords(group: ListedWorkgroup): string {
  return group.limit === null ? "no limit on a scan" : `${humanSize(group.limit)} a query at most`;
}

function Workgroups({ page, window }: { page: AthenaPage; window: Record<string, string> }) {
  const most = Math.max(...page.workgroups.map((group) => group.cost), 0);
  return (
    <section class={`${OV_PANEL} aa-at-groups ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="Workgroups">
      <div class={OV_PANEL_HEAD}>
        <h2>Workgroups</h2>
        <span>what each one spent</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.workgroups.map((group) => (
          <li key={group.name} class="tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line tw:text-[.84rem]">
            <div class="tw:flex tw:justify-between tw:gap-2">
              <a
                class="tw:font-mono tw:font-medium tw:text-ink!"
                href={athenaPage(QUERIES_TAB, { ...window, workgroup: group.name })}
              >
                {group.name}
              </a>
              <span class="tw:[font-variant-numeric:tabular-nums]">{monthlyMoney(group.cost)}</span>
            </div>
            {most ? (
              <div class="tw:h-1.5 tw:my-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
                <i
                  class={`tw:block tw:h-full tw:bg-accent ${GROW_RIGHT}`}
                  style={{ width: `${(group.cost / most) * PERCENT}%` }}
                />
              </div>
            ) : null}
            <p class="tw:m-0 tw:text-muted tw:text-[.76rem]">
              {`${group.queries} quer${group.queries === 1 ? "y" : "ies"} · ${limitWords(group)}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The bill by the tables queries read, dearest first, the rest as one part. */
function billParts(page: AthenaPage): { label: string; cost: number }[] {
  const costs = new Map<string, number>();
  for (const kind of page.kinds) {
    const label = kind.tables.join(", ") || "no table";
    costs.set(label, (costs.get(label) ?? 0) + kind.cost);
  }
  const parts = [...costs]
    .map(([label, cost]) => ({ label, cost }))
    .filter((part) => part.cost > 0)
    .sort((one, other) => other.cost - one.cost)
    .slice(0, BILL_PARTS);
  const rest = (page.totals.cost ?? 0) - parts.reduce((sum, part) => sum + part.cost, 0);
  return rest > SMALLEST_PART ? [...parts, { label: "everything else", cost: rest }] : parts;
}

function Bill({ page, window }: { page: AthenaPage; window: Record<string, string> }) {
  const parts = billParts(page);
  const total = page.totals.cost ?? 0;
  if (!total) return null;
  return (
    <section class={`${OV_PANEL} aa-at-bill ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Where the bill goes">
      <div class={OV_PANEL_HEAD}>
        <h2>Where the bill goes</h2>
        <a href={athenaPage(COSTS_TAB, window)}>by query</a>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {parts.map((part, index) => (
          <i key={index} style={{ width: `${(part.cost / total) * PERCENT}%`, background: partColour(index) }} />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {parts.map((part, index) => (
          <Fragment key={index}>
            <i style={{ background: partColour(index) }} />
            <dt class="tw:font-mono tw:text-[.78rem]">{part.label}</dt>
            <dd>{monthlyMoney(part.cost)}</dd>
          </Fragment>
        ))}
      </dl>
      <p class={`${QUIET} tw:mt-2 tw:mb-0 tw:text-[.76rem]!`}>{page.prices}</p>
    </section>
  );
}

function CrawlerGlance({ page, window }: { page: AthenaPage; window: Record<string, string> }) {
  if (!page.crawlers.length) return null;
  return (
    <section class={`${OV_PANEL} aa-at-crawlers-side ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Crawlers">
      <div class={OV_PANEL_HEAD}>
        <h2>Crawlers</h2>
        <a href={athenaPage(CRAWLERS_TAB, window)}>all of them</a>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.crawlers.map((crawler) => (
          <li
            key={crawler.name}
            class="tw:flex tw:flex-wrap tw:justify-between tw:gap-x-2 tw:gap-y-0.5 tw:py-1.5 tw:text-[.82rem]"
          >
            <a class="tw:font-mono tw:text-ink!" href={athenaPage(CRAWLERS_TAB, { ...window, crawler: crawler.name })}>
              {crawler.name}
            </a>
            <Pill label={crawler.status} tone={crawler.tone} />
            <span class="tw:basis-full tw:text-muted tw:text-[.76rem]">
              {`${crawler.runs} · ${crawler.last ? `last ran ${changedAgo(crawler.last)}` : "never ran"}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Overview tab of the region's page. */
export function Overview({ page, window, offered }: TabProps) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers.overview)}
        findings={page.findings}
        links={verdictLinks(page, window)}
      />
      <Strip page={page} />
      {page.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
      <DayChart page={page} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix in the region's queries, tables and crawlers."
          pageFor={(action) => athenaPageForAction(action, window)}
          labelFor={athenaLabelFor}
          offered={offered}
        />
        <div class="tw:flex tw:flex-col tw:gap-3.5">
          {page.workgroups.length ? <Workgroups page={page} window={window} /> : null}
          <Bill page={page} window={window} />
          <CrawlerGlance page={page} window={window} />
        </div>
      </div>
    </>
  );
}

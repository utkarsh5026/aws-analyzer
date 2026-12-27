/**
 * The Overview tab of a Lambda function's page, drawn from its page as data (GET /api/lambda_functions/functions/<name>,
 * server/lambda_pages.py). It reads top to bottom like a note from someone who checked the function: the verdict in
 * one sentence with where to go next, its headline numbers in one strip (each counting up, a line of its days under
 * it), the share of calls that failed each day with the last change marked, then what to fix (warnings first, numbered,
 * each opening to why, the command to copy and where on the page to look) beside the function at a glance (its runs
 * against the timeout, what it's wired to, what it costs), and the checks it passed.
 */

import { RotateCw } from "lucide-preact";
import type { FunctionPage } from "../../api/function";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { askedDays, dayLimits, dayQuery, daysWords, lastDays } from "../../lib/dayWindow";
import { monthlyMoney, runTime } from "../../lib/functionList";
import { asksOf, type NimAsk } from "../../lib/nimAnswers";
import { actionLabel, type ChartDay, chartDays, monthlyTotal, overviewActionRoute } from "../../lib/overview";
import { hasFailures } from "../../lib/overviewCharts";
import { CHANGES_TAB, functionPage, LAMBDA, PERFORMANCE_TAB, pageForAction } from "../../lib/pages";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import {
  Counted,
  METER,
  METER_FILL,
  Fixes as SharedFixes,
  STRIP,
  Stat,
  type VerdictLink,
  VerdictPanel,
  whole,
} from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { RateChart, RateLegend, Sparkline } from "./OverviewCharts";
import { OverviewSide } from "./OverviewSide";

const ERRORS_TAB = "errors";
const PERCENT = 100;
const DAY_LIMITS = dayLimits("calendar", 30, 90);

function percentOf(part: number, whole_: number): string {
  if (!whole_ || !part) return "";
  const share = (part / whole_) * PERCENT;
  return share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`;
}

function SetupLine({ page }: { page: FunctionPage }) {
  const fn = page.function;
  const runtimeTone = page.runtime.tone === "bad" || page.runtime.tone === "warn" ? "tw:text-warn" : "";
  return (
    <span class="aa-ov-setup tw:text-muted tw:text-[.86rem]">
      <span class={runtimeTone}>{page.runtime.label}</span>
      {` · ${fn.memory.toLocaleString("en-US")} MB · ${fn.timeout} s timeout · ${fn.architecture}`}
    </span>
  );
}

function isFailing(page: FunctionPage): boolean {
  return page.change?.worse === true || page.marks.errors_level === "warn";
}

/** What Nim can be asked while calls fail: why, from the error logs, which are read only then, and how serious it is. */
function failingAsks(page: FunctionPage, address: string): NimAsk[] {
  if (!isFailing(page)) return [];
  const why = { question: "Why is it failing?", address, reading: "Reading its error logs from the last 7 days…" };
  return [why, ...asksOf(page.answers)];
}

function verdictLinks(page: FunctionPage, name: string): VerdictLink[] {
  const links = [];
  if (page.change?.worse) {
    links.push({ label: "What changed", href: functionPage(name, CHANGES_TAB), isPrimary: false });
  }
  if (isFailing(page)) {
    links.push({ label: "Errors by cause", href: functionPage(name, ERRORS_TAB), isPrimary: true });
  } else if (page.marks.near_timeout) {
    links.push({ label: "Performance", href: functionPage(name, PERFORMANCE_TAB), isPrimary: true });
  }
  return links;
}

function Verdict({ page, name }: { page: FunctionPage; name: string }) {
  const why = `api/${LAMBDA}/functions/${encodeURIComponent(name)}/why?since=7d`;
  return (
    <VerdictPanel
      verdict={page.verdict}
      asks={failingAsks(page, why)}
      findings={page.findings}
      links={verdictLinks(page, name)}
    />
  );
}

function Strip({ page }: { page: FunctionPage }) {
  const { metrics, marks } = page;
  const total = monthlyTotal(page);
  const daily = metrics?.daily ?? [];
  const averageOf = (calls: number, sum: number) => (calls ? sum / calls : 0);
  const cost = (
    <Stat label="Cost a month">
      <dd>
        {total === null ? "—" : <Counted value={total} format={monthlyMoney} />}
        <small>estimate</small>
      </dd>
    </Stat>
  );
  if (!metrics?.invocations) {
    return (
      <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        {metrics ? (
          <Stat label={`Calls, ${daysWords(page)}`}>
            <dd>0</dd>
          </Stat>
        ) : null}
        <Stat label="Timeout">
          <dd>{`${page.function.timeout} s`}</dd>
        </Stat>
        {cost}
      </dl>
    );
  }
  const failedTone = marks.errors_level === "warn" ? "bad" : "";
  const longest = metrics.duration_max ?? 0;
  const timeoutMs = page.function.timeout * 1000;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={`Calls, ${daysWords(page)}`}>
        <dd>
          <Counted value={metrics.invocations} format={whole} />
        </dd>
        <Sparkline values={daily.map((day) => day.invocations)} />
      </Stat>
      <Stat label="Failed" tone={failedTone}>
        <dd>
          <Counted value={metrics.errors} format={whole} />
          <small>{percentOf(metrics.errors, metrics.invocations)}</small>
        </dd>
        <Sparkline values={daily.map((day) => day.errors)} tone={failedTone} />
      </Stat>
      <Stat label="Average run">
        <dd>
          <Counted value={averageOf(metrics.invocations, metrics.duration_sum)} format={runTime} />
        </dd>
        <Sparkline values={daily.map((day) => averageOf(day.invocations, day.duration_sum))} />
      </Stat>
      <Stat label="Longest run" tone={marks.near_timeout ? "warn" : ""}>
        <dd>
          {metrics.duration_max === null ? "—" : <Counted value={longest} format={runTime} />}
          <small>{`of ${page.function.timeout} s`}</small>
        </dd>
        <div class={METER} aria-hidden="true">
          <i class={METER_FILL} style={{ width: `${Math.min(longest / timeoutMs, 1) * PERCENT}%` }} />
        </div>
      </Stat>
      {cost}
    </dl>
  );
}

function ChartPanel({ page, days }: { page: FunctionPage; days: ChartDay[] }) {
  if (!page.metrics) return null;
  const failing = hasFailures(days);
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Calls a day">
      <div class={OV_PANEL_HEAD}>
        <h2>{failing ? "Share of calls that failed, a day" : "Calls a day"}</h2>
        <span>{lastDays(page)}</span>
      </div>
      {page.metrics.invocations ? (
        <>
          <RateChart page={page} days={days} />
          <RateLegend failing={failing} />
        </>
      ) : (
        <p class={`aa-ov-no-calls ${QUIET} tw:py-6 tw:text-center tw:m-0`}>
          {`No calls in ${lastDays(page)}, so there is nothing to chart.`}
        </p>
      )}
    </section>
  );
}

function Fixes({ page, name, offered }: { page: FunctionPage; name: string; offered: Set<string> }) {
  return (
    <SharedFixes
      findings={page.findings}
      passing={page.passing}
      empty={`No problems found in its settings or its calls over ${lastDays(page)}.`}
      pageFor={(action) => pageForAction(name, action)}
      labelFor={(action) => actionLabel(name, action)}
      offered={offered}
    />
  );
}

function Unread({ page }: { page: FunctionPage }) {
  const sections = Object.entries(page.errors);
  if (!sections.length) return null;
  const said = sections.map(([section, code]) => `${section} (${code})`).join(", ");
  return <p class={`${B_NOTE} aa-b-warn`}>{`Couldn't read ${said}, so the page says less about them.`}</p>;
}

function Body({ page, name, offered }: { page: FunctionPage; name: string; offered: Set<string> }) {
  const days = chartDays(page);
  return (
    <>
      <Verdict page={page} name={name} />
      <Strip page={page} />
      <Unread page={page} />
      <ChartPanel page={page} days={days} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes page={page} name={name} offered={offered} />
        <OverviewSide page={page} name={name} days={days} />
      </div>
    </>
  );
}

interface OverviewTabProps {
  service: Service;
  name: string;
  /** The address's options: since= and until= are the days read. */
  args: Record<string, string>;
}

/** The Overview tab of `name`'s page. */
export function OverviewTab({ service, name, args }: OverviewTabProps) {
  const days = askedDays(args, DAY_LIMITS);
  const isUsual = !days.until && days.days === DAY_LIMITS.usualDays;
  const query = isUsual ? "" : `?${new URLSearchParams(dayQuery(days))}`;
  const read = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}${query}`);
  const page = read.data;
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  return (
    <ActionsContext.Provider value={actions}>
      <div class={OV}>
        <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:[&_a]:no-underline">
          <DaysPicker
            id="aa-ov-time"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(picked) => functionPage(name, "", picked)}
            disabled={read.reading}
          />
          {page ? <SetupLine page={page} /> : null}
          <span class="tw:ml-auto" />
          {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
          <button type="button" class={GHOST} disabled={read.reading} onClick={read.readAgain}>
            {read.reading ? (
              "Reading…"
            ) : (
              <>
                <Icon of={RotateCw} />
                Read again
              </>
            )}
          </button>
        </div>
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="lambda_functions">Reading its settings, what calls it and CloudWatch's numbers…</Waiting>
        ) : null}
        <PastDays days={days} now="Its settings, and what calls it," />
        {page ? <Body page={page} name={name} offered={offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

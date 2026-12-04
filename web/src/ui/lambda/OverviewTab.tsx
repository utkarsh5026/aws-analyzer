/**
 * The Overview tab of a Lambda function's page, drawn from its page as data (GET /api/lambda_functions/functions/<name>,
 * server/lambda_pages.py). It reads top to bottom like a note from someone who checked the function: the verdict in
 * one sentence with where to go next, its headline numbers in one strip (each counting up, a line of its days under
 * it), the share of calls that failed each day with the last change marked, then what to fix (warnings first, numbered,
 * each opening to why, the command to copy and where on the page to look) beside the function at a glance (its runs
 * against the timeout, what it's wired to, what it costs), and the checks it passed. The notebook's report is one
 * click away (See it as a report).
 */

import { ArrowRight, Check, ChevronDown, RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { PageFinding } from "../../api/errors";
import type { FunctionPage } from "../../api/function";
import type { Service } from "../../api/types";
import { ActionsContext, Prose } from "../../blocks/actions";
import { Commands, RunButtons } from "../../blocks/Findings";
import { cliCommands, findingImpact, runnableCalls } from "../../blocks/findingParts";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { monthlyMoney, runTime } from "../../lib/functionList";
import { actionLabel, type ChartDay, chartDays, monthlyTotal, overviewActionRoute } from "../../lib/overview";
import { fixGroups, hasFailures } from "../../lib/overviewCharts";
import { functionPage, LAMBDA, PERFORMANCE_TAB, pageForAction } from "../../lib/pages";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, STATUS } from "../look";
import { useCountUp } from "../useCountUp";
import { useRead } from "../useRead";
import { RateChart, RateLegend, Sparkline } from "./OverviewCharts";
import { OverviewSide } from "./OverviewSide";

const ERRORS_TAB = "errors";
const PERCENT = 100;

const VERDICT = [
  "aa-ov-verdict tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-3.5 tw:items-center tw:py-4 tw:px-4.5",
  "tw:rounded-xl tw:border tw:border-line tw:bg-surface",
  "tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_20%,var(--line))]",
  "tw:[&.aa-tone-bad]:[background:linear-gradient(100deg,var(--bad-soft),var(--surface)_70%)]",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:[background:linear-gradient(100deg,var(--warn-soft),var(--surface)_70%)]",
  "tw:[&.aa-tone-ok]:[background:linear-gradient(100deg,color-mix(in_srgb,var(--ok)_9%,var(--surface)),var(--surface)_70%)]",
].join(" ");
const BEACON = [
  "aa-ov-beacon tw:relative tw:w-2.5 tw:h-2.5 tw:rounded-full tw:bg-muted tw:[.aa-tone-bad_&]:bg-bad",
  "tw:[.aa-tone-warn_&]:bg-warn tw:[.aa-tone-ok_&]:bg-ok tw:after:absolute tw:after:-inset-1.5 tw:after:rounded-full",
  "tw:after:border-2 tw:after:border-current tw:after:opacity-0 tw:[.aa-tone-bad_&]:text-bad",
  "tw:[.aa-tone-bad_&]:after:motion-safe:[animation:aa-ping_2.4s_ease-out_1s_infinite]",
].join(" ");
const BUTTON = [
  "aa-ov-go tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1.5 tw:px-3 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:text-[.84rem] tw:font-medium tw:no-underline tw:whitespace-nowrap",
  "tw:motion-safe:[transition:border-color_.15s,background-color_.15s,translate_.15s] tw:hover:border-accent",
  "tw:motion-safe:hover:-translate-y-px tw:[&.aa-primary]:bg-accent tw:[&.aa-primary]:border-accent",
  "tw:[&.aa-primary]:text-surface tw:[&.aa-primary:hover]:bg-accent-deep",
].join(" ");
const STRIP = [
  "aa-ov-strip tw:grid tw:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] tw:m-0 tw:bg-surface tw:border",
  "tw:border-line tw:rounded-xl tw:overflow-hidden",
].join(" ");
const STAT = [
  "aa-ov-stat tw:pt-3 tw:px-4 tw:pb-2.5 tw:min-w-0 tw:[&+&]:border-l tw:[&+&]:border-line tw:[&_dt]:text-[.76rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:mt-px tw:[&_dd]:text-[1.3rem] tw:[&_dd]:font-semibold",
  "tw:[&_dd]:[letter-spacing:-.01em] tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&_small]:ml-1.5 tw:[&_small]:text-[.76rem] tw:[&_small]:font-normal tw:[&_small]:text-muted",
  "tw:[&.aa-tone-bad_dd]:text-bad tw:[&.aa-tone-warn_dd]:text-warn",
].join(" ");
const METER = "aa-ov-meter tw:relative tw:h-1.5 tw:mt-3.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden";
const METER_FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-[3px] tw:bg-accent tw:[.aa-tone-warn_&]:bg-warn",
  "tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1.2s_cubic-bezier(.2,.7,.2,1)_.4s_both]",
].join(" ");
const GROUP = [
  "aa-ov-group tw:flex tw:items-center tw:gap-2 tw:mt-1 tw:mb-2 tw:text-[.72rem] tw:font-semibold tw:uppercase",
  "tw:[letter-spacing:.07em] tw:text-muted tw:after:flex-1 tw:after:h-px tw:after:bg-line",
].join(" ");
const FIX = [
  "aa-ov-fix tw:bg-surface tw:border tw:border-line tw:rounded-[10px]",
  "tw:motion-safe:[transition:border-color_.15s,box-shadow_.2s] tw:hover:border-line-2",
  "tw:hover:shadow-[0_4px_16px_rgba(43,38,34,.06)]",
].join(" ");
const FIX_FACE = [
  "aa-ov-fix-face tw:grid tw:grid-cols-[26px_minmax(0,1fr)_auto_16px] tw:gap-x-3 tw:gap-y-0.5 tw:items-start tw:w-full",
  "tw:py-3 tw:px-3.5 tw:border-0 tw:bg-transparent tw:text-left tw:text-ink tw:font-sans tw:cursor-pointer",
  "tw:rounded-[10px] tw:[.aa-later_&]:py-2.5",
].join(" ");
const RANK = [
  "aa-ov-rank tw:grid tw:place-items-center tw:w-[22px] tw:h-[22px] tw:rounded-full tw:font-mono tw:text-[.72rem]",
  "tw:font-semibold tw:bg-paper-2 tw:text-muted tw:[.aa-first_&]:bg-bad-soft tw:[.aa-first_&]:text-bad",
].join(" ");
const IMPACT = [
  "aa-ov-impact tw:col-start-3 tw:row-start-1 tw:py-px tw:px-2 tw:rounded-full tw:text-[.74rem] tw:font-medium",
  "tw:whitespace-nowrap tw:bg-paper-2 tw:text-muted tw:[.aa-first_&]:bg-bad-soft tw:[.aa-first_&]:text-bad",
].join(" ");
const CHEVRON = [
  "tw:col-start-4 tw:row-start-1 tw:justify-self-end tw:pt-0.5 tw:text-muted tw:motion-safe:[transition:rotate_.25s_ease]",
  "tw:in-aria-expanded:rotate-180",
].join(" ");
const FIX_BODY = [
  "aa-ov-fix-body tw:grid tw:grid-rows-[0fr] tw:motion-safe:[transition:grid-template-rows_.35s_cubic-bezier(.2,.7,.2,1)]",
  "tw:[.aa-open_&]:grid-rows-[1fr]",
].join(" ");
const FIX_INNER = [
  "tw:flex tw:flex-col tw:gap-2.5 tw:pt-0 tw:pr-3.5 tw:pb-3.5 tw:pl-[52px] tw:text-[.88rem]",
  "tw:[&_p]:m-0 tw:[&_.aa-b-command]:mt-0 tw:[&_.aa-b-finding-actions]:mt-0",
].join(" ");
const PASSING = [
  "aa-ov-passing tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none tw:[&_li]:inline-flex",
  "tw:[&_li]:items-center tw:[&_li]:gap-1 tw:[&_li]:py-0.5 tw:[&_li]:pl-2 tw:[&_li]:pr-2.5 tw:[&_li]:rounded-full",
  "tw:[&_li]:text-[.8rem] tw:[&_li]:[background:color-mix(in_srgb,var(--ok)_9%,var(--surface))]",
  "tw:[&_svg]:text-ok",
].join(" ");

/** A headline number that counts up into place, written by `format`. */
function Counted({ value, format }: { value: number; format: (value: number) => string }) {
  const shown = useCountUp(value);
  return <>{format(shown)}</>;
}

function whole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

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

function verdictLinks(page: FunctionPage, name: string): { label: string; href: string; isPrimary: boolean }[] {
  const links = [];
  if (page.change?.worse) {
    links.push({ label: "What changed", href: routeFor(LAMBDA, "diff", { name, run: "1" }), isPrimary: false });
  }
  if (page.change?.worse || page.marks.errors_level === "warn") {
    links.push({ label: "Errors by cause", href: functionPage(name, ERRORS_TAB), isPrimary: true });
  } else if (page.marks.near_timeout) {
    links.push({ label: "Performance", href: functionPage(name, PERFORMANCE_TAB), isPrimary: true });
  }
  return links;
}

function Verdict({ page, name }: { page: FunctionPage; name: string }) {
  const { verdict } = page;
  const tone = verdict.tone ? ` aa-tone-${verdict.tone}` : "";
  return (
    <section class={`${VERDICT}${tone} ${OV_ENTER}`} role="status" aria-label="Verdict">
      <span class={BEACON} aria-hidden="true" />
      <div class="tw:min-w-0">
        <h2 class="aa-ov-verdict-head tw:m-0 tw:text-[1.08rem] tw:font-semibold tw:leading-snug">{verdict.headline}</h2>
        {verdict.detail ? (
          <p class="aa-ov-verdict-detail tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.88rem]">{verdict.detail}</p>
        ) : null}
      </div>
      <div class="tw:flex tw:gap-2">
        {verdictLinks(page, name).map((link) => (
          <a key={link.label} class={`${BUTTON}${link.isPrimary ? " aa-primary" : ""}`} href={link.href}>
            {link.label}
            {link.isPrimary ? <Icon of={ArrowRight} size={14} /> : null}
          </a>
        ))}
      </div>
    </section>
  );
}

function Stat(props: { label: string; tone?: string; children: preact.ComponentChildren }) {
  const tone = props.tone ? ` aa-tone-${props.tone}` : "";
  return (
    <div class={`${STAT}${tone}`}>
      <dt>{props.label}</dt>
      {props.children}
    </div>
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
          <Stat label={`Calls, ${page.days} days`}>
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
      <Stat label={`Calls, ${page.days} days`}>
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
        <span>{`last ${page.days} days`}</span>
      </div>
      {page.metrics.invocations ? (
        <>
          <RateChart page={page} days={days} />
          <RateLegend failing={failing} />
        </>
      ) : (
        <p class={`aa-ov-no-calls ${QUIET} tw:py-6 tw:text-center tw:m-0`}>
          {`No calls in the last ${page.days} days, so there is nothing to chart.`}
        </p>
      )}
    </section>
  );
}

function PageLinks({ name, finding }: { name: string; finding: PageFinding }) {
  const onPage = finding.actions.filter((action) => pageForAction(name, action));
  if (!onPage.length) return null;
  return (
    <div class="aa-ov-fix-links tw:flex tw:flex-wrap tw:gap-3.5 tw:text-[.86rem]">
      {onPage.map((action) => (
        <a
          key={action.call}
          class="tw:font-medium tw:inline-flex tw:items-center tw:gap-1"
          href={pageForAction(name, action) ?? ""}
        >
          {actionLabel(name, action)}
          <Icon of={ArrowRight} size={13} />
        </a>
      ))}
    </div>
  );
}

function offPageCalls(name: string, finding: PageFinding, offered: Set<string>): Action[] {
  return runnableCalls(finding, offered).filter((action) => !pageForAction(name, action));
}

interface FixProps {
  name: string;
  finding: PageFinding;
  rank: number;
  isFirst: boolean;
  startsOpen: boolean;
  offered: Set<string>;
  step: number;
}

function Fix({ name, finding, rank, isFirst, startsOpen, offered, step }: FixProps) {
  const [isOpen, setOpen] = useState(startsOpen);
  const impact = findingImpact(finding);
  const [why, ...rest] = finding.points;
  const shownWhy = isFirst ? why : undefined;
  const more = isFirst ? rest : finding.points;
  return (
    <li
      class={`${FIX} ${isFirst ? "aa-first" : "aa-later"}${isOpen ? " aa-open" : ""} ${OV_ENTER}`}
      style={{ "--aa-step": step }}
    >
      <button type="button" class={FIX_FACE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span class={RANK}>{rank}</span>
        <span class="aa-ov-fix-head tw:font-semibold tw:text-[.92rem] tw:leading-snug tw:[.aa-later_&]:font-medium">
          <Prose parts={finding.headline} shortCli />
        </span>
        {impact ? <span class={IMPACT}>{impact}</span> : null}
        {shownWhy ? (
          <span class="aa-ov-fix-why tw:col-start-2 tw:col-span-2 tw:text-muted tw:text-[.86rem] tw:leading-normal">
            <Prose parts={shownWhy} shortCli />
          </span>
        ) : null}
        <span class={CHEVRON}>
          <Icon of={ChevronDown} size={15} />
        </span>
      </button>
      <div class={FIX_BODY}>
        <div class="tw:overflow-hidden">
          <div class={FIX_INNER}>
            {more.map((point, index) => (
              <p key={index} class="tw:text-muted">
                <Prose parts={point} shortCli />
              </p>
            ))}
            <Commands actions={cliCommands(finding)} />
            <PageLinks name={name} finding={finding} />
            <RunButtons actions={offPageCalls(name, finding, offered)} />
          </div>
        </div>
      </div>
    </li>
  );
}

function FixList(props: {
  name: string;
  findings: PageFinding[];
  start: number;
  isFirst: boolean;
  offered: Set<string>;
}) {
  return (
    <ol class="aa-ov-fixes tw:flex tw:flex-col tw:gap-2 tw:m-0 tw:mb-4.5 tw:p-0 tw:list-none">
      {props.findings.map((finding, index) => (
        <Fix
          key={finding.message}
          name={props.name}
          finding={finding}
          rank={props.start + index}
          isFirst={props.isFirst}
          startsOpen={props.isFirst && index === 0}
          offered={props.offered}
          step={3 + Math.min(props.start + index, 8)}
        />
      ))}
    </ol>
  );
}

function Fixes({ page, name, offered }: { page: FunctionPage; name: string; offered: Set<string> }) {
  const { first, later } = fixGroups(page.findings);
  return (
    <div class="aa-ov-todo tw:min-w-0">
      {first.length ? (
        <>
          <h2 class={GROUP}>Fix first</h2>
          <FixList name={name} findings={first} start={1} isFirst offered={offered} />
        </>
      ) : null}
      {later.length ? (
        <>
          <h2 class={GROUP}>When you have time</h2>
          <FixList name={name} findings={later} start={first.length + 1} isFirst={false} offered={offered} />
        </>
      ) : null}
      {!page.findings.length ? (
        <p class={`${B_NOTE} aa-b-ok`}>{`No problems found in its settings or its last ${page.days} days.`}</p>
      ) : null}
      {page.passing.length ? (
        <>
          <h2 class={GROUP}>Passing</h2>
          <ul class={`${PASSING} ${OV_ENTER}`} style={{ "--aa-step": 9 }}>
            {page.passing.map((check) => (
              <li key={check}>
                <Icon of={Check} size={13} />
                {check}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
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

/** The Overview tab of `name`'s page. */
export function OverviewTab({ service, name }: { service: Service; name: string }) {
  const read = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}`);
  const page = read.data;
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const report = routeFor(LAMBDA, "function_info", { name, run: "1" });
  return (
    <ActionsContext.Provider value={actions}>
      <div class={OV}>
        <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:[&_a]:no-underline">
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
          <a class={GHOST} href={report}>
            See it as a report
          </a>
        </div>
        {read.error ? <p class={`${STATUS} aa-bad`}>{`Couldn't read ${name}: ${read.error}`}</p> : null}
        {!page && read.reading ? (
          <p class={QUIET}>Reading its settings, what calls it and CloudWatch's last 30 days…</p>
        ) : null}
        {page ? <Body page={page} name={name} offered={offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

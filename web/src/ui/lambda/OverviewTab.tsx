/**
 * The Overview tab of a Lambda function's page, drawn from its page as data (GET /api/lambda_functions/functions/<name>,
 * server/lambda_pages.py): the headline cards with a sparkline each, its findings as cards with buttons (a call about
 * this function opens its tab, any other its command's page), Wired to (what calls it, the function, where its results,
 * failed events and logs go; a caller whose rule clashes with its settings in red with why and the fix, each box a link
 * to its page), its calls a day with the deploys marked, and what it costs a month by part. The notebook's report is
 * one click away (See it as a report).
 */

import { RotateCw } from "lucide-preact";
import type { FunctionPage, WireNode } from "../../api/function";
import type { Service } from "../../api/types";
import { ActionsContext, Prose } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import {
  actionLabel,
  busiestDay,
  type ChartDay,
  chartDays,
  costParts,
  counted,
  dayWords,
  type OverviewCard,
  overviewActionRoute,
  overviewCards,
  wireTarget,
} from "../../lib/overview";
import { LAMBDA, pageForAction } from "../../lib/pages";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, LEVEL, OV, OV_H, QUIET, STATUS } from "../look";
import { useRead } from "../useRead";

const OV_SPARK = [
  "aa-ov-spark tw:flex tw:items-end tw:gap-[1px] tw:h-4.5 tw:mt-1 tw:[&_span]:flex-1",
  "tw:[&_span]:min-h-0 tw:[&:is(html_*)_span]:rounded-[1px] tw:[&_span]:bg-line-2",
  "tw:[.aa-ov-card.aa-tone-bad_&_span]:[background:color-mix(in_srgb,var(--bad)_55%,var(--line-2))]",
].join(" ");
const OV_CARD = [
  "aa-ov-card tw:flex tw:flex-col tw:gap-0.5 tw:py-2.5 tw:px-3 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface tw:[&_dt]:text-muted tw:[&_dt]:text-[.74rem] tw:[&_dd]:m-0",
  "tw:[&_dd]:text-[1.05rem] tw:[&_dd]:font-semibold tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&.aa-tone-warn]:border-warn tw:[&.aa-tone-warn_dd]:text-warn tw:[&.aa-tone-bad]:border-bad",
  "tw:[&.aa-tone-bad_dd]:text-bad tw:[.aa-cost-outcome_&_span]:text-[.74rem]",
  "tw:[.aa-cost-outcome_&_span]:text-muted tw:[.aa-cost-outcome_&.aa-tone-warn_span]:text-warn",
].join(" ");
const OV_FINDING = [
  "aa-ov-finding tw:flex tw:flex-col tw:gap-1.5 tw:py-3 tw:px-3.5 tw:border tw:border-line",
  "tw:border-l-3 tw:border-l-line-2 tw:rounded-[10px] tw:bg-surface tw:text-[.86rem]",
  "tw:[&.aa-ov-warn]:border-l-warn",
].join(" ");
const OV_FINDING_ACTIONS = [
  "aa-ov-finding-actions tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-auto tw:pt-1 tw:[&_a]:no-underline",
  "tw:[&_a]:text-[.8rem]",
].join(" ");
const OV_FINDINGS = [
  "aa-ov-findings tw:grid tw:grid-cols-[repeat(auto-fill,minmax(320px,1fr))] tw:gap-2.5 tw:m-0 tw:p-0",
  "tw:list-none",
].join(" ");
const OV_NODE_NAME = [
  "aa-ov-node-name tw:font-mono tw:font-semibold tw:text-ink tw:[overflow-wrap:anywhere]",
  "tw:[font-variant-ligatures:none] tw:[&:is(a)]:no-underline tw:[&:hover:is(a)]:text-accent",
  "tw:[&:hover:is(a)]:underline",
].join(" ");
const OV_NODE = [
  "aa-ov-node tw:flex tw:flex-col tw:gap-0.5 tw:py-[9px] tw:px-3 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface tw:text-[.84rem] tw:min-w-0 tw:[&.aa-tone-warn]:border-warn",
  "tw:[&.aa-tone-bad]:border-2 tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
].join(" ");
const OV_NODE_KIND = "aa-ov-node-kind tw:text-muted tw:text-[.7rem] tw:[letter-spacing:.04em] tw:uppercase";
const OV_NODE_DETAIL = "aa-ov-node-detail tw:text-muted tw:text-[.78rem]";
const OV_WIRING = [
  "aa-ov-wiring tw:grid tw:grid-cols-[minmax(0,1fr)_auto_minmax(180px,.8fr)_auto_minmax(0,1fr)]",
  "tw:gap-3 tw:[align-items:start] tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const OV_SIDE = [
  "aa-ov-side tw:[&_ul]:flex tw:[&_ul]:flex-col tw:[&_ul]:gap-2 tw:[&_ul]:m-0 tw:[&_ul]:p-0",
  "tw:[&_ul]:list-none",
].join(" ");
const OV_SIDE_HEAD = [
  "aa-ov-side-head tw:mt-0 tw:mx-0 tw:mb-1.5 tw:text-muted tw:text-[.72rem] tw:[letter-spacing:.05em]",
  "tw:uppercase",
].join(" ");
const OV_ARROW = [
  "aa-ov-arrow tw:[align-self:center] tw:text-muted tw:text-[1.4rem]",
  "tw:[@media(max-width:900px)]:[transform:rotate(90deg)]",
  "tw:[@media(max-width:900px)]:[justify-self:center]",
].join(" ");
const OV_CENTER = [
  "aa-ov-center tw:[align-self:center] tw:flex tw:flex-col tw:gap-0.5 tw:py-[9px] tw:px-3",
  "tw:rounded-[10px] tw:text-[.84rem] tw:min-w-0 tw:border-2 tw:border-accent tw:bg-accent-soft",
].join(" ");
const OV_DAY = [
  "aa-ov-day tw:relative tw:flex-1 tw:flex tw:items-end tw:h-full",
  "tw:[&.aa-ov-deploy::before]:[content:''] tw:[&.aa-ov-deploy::before]:absolute",
  "tw:[&.aa-ov-deploy::before]:left-[50%] tw:[&.aa-ov-deploy::before]:top-0",
  "tw:[&.aa-ov-deploy::before]:bottom-0 tw:[&.aa-ov-deploy::before]:border-l-2",
  "tw:[&.aa-ov-deploy::before]:[border-left-style:dashed] tw:[&.aa-ov-deploy::before]:border-l-accent",
].join(" ");
const OV_DAY_BAR = [
  "aa-ov-day-bar tw:flex tw:flex-col tw:justify-end tw:w-full tw:min-h-0 tw:[border-radius:2px_2px_0_0]",
  "tw:bg-line-2 tw:overflow-hidden",
].join(" ");
const OV_CHART = [
  "aa-ov-chart tw:flex tw:items-end tw:gap-0.5 tw:h-[120px] tw:p-1.5 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface",
].join(" ");
const OV_LEGEND = [
  "aa-ov-legend tw:mt-1.5 tw:mx-0 tw:mb-0 tw:text-[.78rem] tw:flex tw:flex-wrap tw:items-center",
  "tw:gap-1",
].join(" ");
const OV_KEY = [
  "aa-ov-key tw:inline-block tw:w-2.5 tw:h-2.5 tw:rounded-xs tw:align-middle",
  "tw:[:where(&).aa-ov-part-0]:bg-accent",
  "tw:[:where(&).aa-ov-part-1]:[background:color-mix(in_srgb,var(--accent)_55%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-2]:[background:color-mix(in_srgb,var(--accent)_30%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-3]:bg-line-2 tw:[:where(&).aa-ov-part-4]:bg-line-2",
  "tw:[:where(&).aa-ov-part-5]:bg-line-2",
].join(" ");
const OV_KEY_DEPLOY = [
  "aa-ov-key-deploy tw:[&]:w-0.5 tw:[&]:h-3 tw:border-l-2 tw:[border-left-style:dashed]",
  "tw:border-l-accent tw:[&]:rounded-none",
].join(" ");
const OV_PART = [
  "aa-ov-part tw:[flex-basis:0] tw:min-w-[3px] tw:[:where(&).aa-ov-part-0]:bg-accent",
  "tw:[:where(&).aa-ov-part-1]:[background:color-mix(in_srgb,var(--accent)_55%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-2]:[background:color-mix(in_srgb,var(--accent)_30%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-3]:bg-line-2 tw:[:where(&).aa-ov-part-4]:bg-line-2",
  "tw:[:where(&).aa-ov-part-5]:bg-line-2",
].join(" ");
const OV_PARTS = [
  "aa-ov-parts tw:flex tw:flex-col tw:gap-1 tw:mt-2.5 tw:mx-0 tw:mb-1.5 tw:p-0 tw:list-none",
  "tw:text-[.84rem] tw:[&_li]:flex tw:[&_li]:items-center tw:[&_li]:gap-2",
].join(" ");
const OV_PAIR = [
  "aa-ov-pair tw:grid tw:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] tw:gap-6 tw:[align-items:start]",
  "tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");

const PERCENT = 100;
const SMALLEST_BAR = 3;
const LEVEL_WORDS: Record<string, string> = { warn: "Warning", info: "Note" };

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const peak = Math.max(...values);
  return (
    <span class={OV_SPARK} aria-hidden="true">
      {values.map((value, index) => (
        <span
          key={index}
          style={{ height: `${peak ? Math.max((value / peak) * PERCENT, value ? SMALLEST_BAR : 0) : 0}%` }}
        />
      ))}
    </span>
  );
}

function Cards({ cards }: { cards: OverviewCard[] }) {
  return (
    <dl class="aa-ov-cards tw:grid tw:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] tw:gap-2.5 tw:m-0">
      {cards.map((card) => (
        <div key={card.label} class={`${OV_CARD}${card.tone ? ` aa-tone-${card.tone}` : ""}`}>
          <dt>{card.label}</dt>
          <dd>{card.value}</dd>
          <Sparkline values={card.series} />
        </div>
      ))}
    </dl>
  );
}

function FindingCard({ name, finding }: { name: string; finding: FunctionPage["findings"][number] }) {
  const level = finding.level === "warn" ? "warn" : "info";
  const onPage = finding.actions.filter((action) => pageForAction(name, action));
  return (
    <li class={`${OV_FINDING} aa-ov-${level}`}>
      <span class={`${LEVEL} aa-level-${level}`}>{LEVEL_WORDS[level]}</span>
      <p class="aa-ov-finding-head tw:m-0 tw:font-semibold">
        <Prose parts={finding.headline} />
      </p>
      {finding.points.map((point, index) => (
        <p key={index} class="aa-ov-finding-point tw:m-0 tw:text-muted tw:[overflow-wrap:anywhere]">
          <Prose parts={point} />
        </p>
      ))}
      {onPage.length ? (
        <div class={OV_FINDING_ACTIONS}>
          {onPage.map((action) => (
            <a key={action.call} class={GHOST} href={pageForAction(name, action) ?? ""}>
              {actionLabel(name, action)}
            </a>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function FindingCards({ name, page }: { name: string; page: FunctionPage }) {
  if (!page.findings.length) {
    return <p class={`${B_NOTE} aa-b-ok`}>{`No problems found in its settings or its last ${page.days} days.`}</p>;
  }
  return (
    <section aria-label="Findings">
      <h2 class={OV_H}>{`What to look at (${page.findings.length})`}</h2>
      <ul class={OV_FINDINGS}>
        {page.findings.map((finding) => (
          <FindingCard key={finding.message} name={name} finding={finding} />
        ))}
      </ul>
    </section>
  );
}

function NodeBox({ node, name }: { node: WireNode; name: string }) {
  const href = wireTarget(node, name);
  const title = href ? (
    <a href={href} class={OV_NODE_NAME}>
      {node.name}
    </a>
  ) : (
    <span class={OV_NODE_NAME}>{node.name}</span>
  );
  return (
    <li class={`${OV_NODE}${node.tone ? ` aa-tone-${node.tone}` : ""}`}>
      <span class={OV_NODE_KIND}>{node.kind}</span>
      {title}
      {node.detail ? <span class={OV_NODE_DETAIL}>{node.detail}</span> : null}
      {node.why_parts.length ? (
        <span class="aa-ov-node-why tw:text-bad tw:text-[.8rem]">
          <Prose parts={node.why_parts} />
        </span>
      ) : null}
      {node.fix_parts.length ? (
        <span class="aa-ov-node-fix tw:mt-1 tw:text-[.8rem] tw:[overflow-wrap:anywhere]">
          <Prose parts={node.fix_parts} />
        </span>
      ) : null}
    </li>
  );
}

function clashWords(count: number): string {
  const who = count === 1 ? "1 caller clashes" : `${count} callers clash`;
  return `${who} with its settings: in red above, with the fix.`;
}

function Wired({ name, page }: { name: string; page: FunctionPage }) {
  const { wiring } = page;
  return (
    <section class="aa-ov-wired" aria-label="Wired to">
      <h2 class={OV_H}>Wired to</h2>
      <div class={OV_WIRING}>
        <div class={OV_SIDE}>
          <p class={OV_SIDE_HEAD}>Calls it</p>
          {wiring.inputs.length ? (
            <ul>
              {wiring.inputs.map((node) => (
                <NodeBox key={`${node.kind}|${node.name}`} node={node} name={name} />
              ))}
            </ul>
          ) : (
            <p class={QUIET}>{wiring.empty}</p>
          )}
        </div>
        <span class={OV_ARROW} aria-hidden="true">
          →
        </span>
        <div class={OV_CENTER}>
          <span class={OV_NODE_KIND}>Lambda function</span>
          <span class={OV_NODE_NAME}>{wiring.name}</span>
          <span class={OV_NODE_DETAIL}>{wiring.runs}</span>
        </div>
        <span class={OV_ARROW} aria-hidden="true">
          →
        </span>
        <div class={OV_SIDE}>
          <p class={OV_SIDE_HEAD}>Where things go</p>
          <ul>
            {wiring.outputs.map((node) => (
              <NodeBox key={`${node.kind}|${node.name}`} node={node} name={name} />
            ))}
          </ul>
        </div>
      </div>
      {wiring.clashes.length ? (
        <p class="aa-ov-clash-note tw:mt-2 tw:mx-0 tw:mb-0 tw:text-bad tw:text-[.84rem]">
          {clashWords(wiring.clashes.length)}
        </p>
      ) : null}
    </section>
  );
}

function DayColumn({ day, peak }: { day: ChartDay; peak: number }) {
  const height = peak ? Math.max((day.calls / peak) * PERCENT, day.calls ? SMALLEST_BAR : 0) : 0;
  const failed = day.calls ? Math.min(day.failed / day.calls, 1) * PERCENT : 0;
  return (
    <span class={`${OV_DAY}${day.deploys.length ? " aa-ov-deploy" : ""}`} title={dayWords(day)}>
      <span class={OV_DAY_BAR} style={{ height: `${height}%` }}>
        <span class="aa-ov-day-bad tw:bg-bad" style={{ height: `${failed}%` }} />
      </span>
    </span>
  );
}

function CallsChart({ page }: { page: FunctionPage }) {
  if (!page.metrics) return null;
  const days = chartDays(page);
  const peak = busiestDay(days);
  const deploys = days.filter((day) => day.deploys.length).length;
  return (
    <section aria-label="Calls a day">
      <h2 class={OV_H}>{`Calls a day, last ${page.days} days`}</h2>
      <div class={OV_CHART} role="img" aria-label={`Calls a day; the busiest day had ${peak.toLocaleString("en-US")}`}>
        {days.map((day) => (
          <DayColumn key={day.day} day={day} peak={peak} />
        ))}
      </div>
      <p class={OV_LEGEND}>
        <span class={`${OV_KEY} aa-ov-key-calls tw:bg-line-2`} /> calls{" "}
        <span class={`${OV_KEY} aa-ov-key-bad tw:bg-bad`} /> failed
        {deploys ? (
          <>
            {" "}
            <span class={`${OV_KEY} ${OV_KEY_DEPLOY}`} /> {counted(deploys, "day")} with a deploy
          </>
        ) : null}
        <span class={QUIET}> · CloudWatch's UTC days; point at a day for its numbers</span>
      </p>
    </section>
  );
}

function Cost({ page }: { page: FunctionPage }) {
  const parts = costParts(page);
  if (!parts.length) return null;
  return (
    <section aria-label="Cost a month">
      <h2 class={OV_H}>Where its cost goes</h2>
      <div class="aa-ov-split tw:flex tw:gap-0.5 tw:h-3.5 tw:rounded-[7px] tw:overflow-hidden" aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.key} class={`${OV_PART} aa-ov-part-${index}`} style={{ flexGrow: part.share }} />
        ))}
      </div>
      <ul class={OV_PARTS}>
        {parts.map((part, index) => (
          <li key={part.key}>
            <span class={`${OV_KEY} aa-ov-part-${index}`} />
            {`${part.label}: ${monthlyMoney(part.dollars)} (${Math.round(part.share * PERCENT)}%)`}
          </li>
        ))}
      </ul>
      <p class={QUIET}>An estimate at list prices, from the last {page.days} days' calls and logs.</p>
    </section>
  );
}

function Unread({ page }: { page: FunctionPage }) {
  const sections = Object.entries(page.errors);
  if (!sections.length) return null;
  const said = sections.map(([section, code]) => `${section} (${code})`).join(", ");
  return <p class={`${B_NOTE} aa-b-warn`}>{`Couldn't read ${said}, so the page says less about them.`}</p>;
}

/** The Overview tab of `name`'s page. */
export function OverviewTab({ service, name }: { service: Service; name: string }) {
  const read = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}`);
  const page = read.data;
  const actions = {
    offered: new Set(service.commands.map((command) => command.name)),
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
          {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
        </div>
        {read.error ? <p class={`${STATUS} aa-bad`}>{`Couldn't read ${name}: ${read.error}`}</p> : null}
        {!page && read.reading ? (
          <p class={QUIET}>Reading its settings, what calls it and CloudWatch's last 30 days…</p>
        ) : null}
        {page ? (
          <>
            <Cards cards={overviewCards(page)} />
            <Unread page={page} />
            <FindingCards name={name} page={page} />
            <Wired name={name} page={page} />
            <div class={OV_PAIR}>
              <CallsChart page={page} />
              <Cost page={page} />
            </div>
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}

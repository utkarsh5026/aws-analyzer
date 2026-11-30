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
import { useRead } from "../useRead";

const PERCENT = 100;
const SMALLEST_BAR = 3;
const LEVEL_WORDS: Record<string, string> = { warn: "Warning", info: "Note" };

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const peak = Math.max(...values);
  return (
    <span class="aa-ov-spark" aria-hidden="true">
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
    <dl class="aa-ov-cards">
      {cards.map((card) => (
        <div key={card.label} class={`aa-ov-card${card.tone ? ` aa-tone-${card.tone}` : ""}`}>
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
    <li class={`aa-ov-finding aa-ov-${level}`}>
      <span class={`aa-level aa-level-${level}`}>{LEVEL_WORDS[level]}</span>
      <p class="aa-ov-finding-head">
        <Prose parts={finding.headline} />
      </p>
      {finding.points.map((point, index) => (
        <p key={index} class="aa-ov-finding-point">
          <Prose parts={point} />
        </p>
      ))}
      {onPage.length ? (
        <div class="aa-ov-finding-actions">
          {onPage.map((action) => (
            <a key={action.call} class="aa-ghost" href={pageForAction(name, action) ?? ""}>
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
    return <p class="aa-b-note aa-b-ok">{`No problems found in its settings or its last ${page.days} days.`}</p>;
  }
  return (
    <section aria-label="Findings">
      <h2 class="aa-ov-h">{`What to look at (${page.findings.length})`}</h2>
      <ul class="aa-ov-findings">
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
    <a href={href} class="aa-ov-node-name">
      {node.name}
    </a>
  ) : (
    <span class="aa-ov-node-name">{node.name}</span>
  );
  return (
    <li class={`aa-ov-node${node.tone ? ` aa-tone-${node.tone}` : ""}`}>
      <span class="aa-ov-node-kind">{node.kind}</span>
      {title}
      {node.detail ? <span class="aa-ov-node-detail">{node.detail}</span> : null}
      {node.why_parts.length ? (
        <span class="aa-ov-node-why">
          <Prose parts={node.why_parts} />
        </span>
      ) : null}
      {node.fix_parts.length ? (
        <span class="aa-ov-node-fix">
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
      <h2 class="aa-ov-h">Wired to</h2>
      <div class="aa-ov-wiring">
        <div class="aa-ov-side">
          <p class="aa-ov-side-head">Calls it</p>
          {wiring.inputs.length ? (
            <ul>
              {wiring.inputs.map((node) => (
                <NodeBox key={`${node.kind}|${node.name}`} node={node} name={name} />
              ))}
            </ul>
          ) : (
            <p class="aa-quiet">{wiring.empty}</p>
          )}
        </div>
        <span class="aa-ov-arrow" aria-hidden="true">
          →
        </span>
        <div class="aa-ov-center">
          <span class="aa-ov-node-kind">Lambda function</span>
          <span class="aa-ov-node-name">{wiring.name}</span>
          <span class="aa-ov-node-detail">{wiring.runs}</span>
        </div>
        <span class="aa-ov-arrow" aria-hidden="true">
          →
        </span>
        <div class="aa-ov-side">
          <p class="aa-ov-side-head">Where things go</p>
          <ul>
            {wiring.outputs.map((node) => (
              <NodeBox key={`${node.kind}|${node.name}`} node={node} name={name} />
            ))}
          </ul>
        </div>
      </div>
      {wiring.clashes.length ? <p class="aa-ov-clash-note">{clashWords(wiring.clashes.length)}</p> : null}
    </section>
  );
}

function DayColumn({ day, peak }: { day: ChartDay; peak: number }) {
  const height = peak ? Math.max((day.calls / peak) * PERCENT, day.calls ? SMALLEST_BAR : 0) : 0;
  const failed = day.calls ? Math.min(day.failed / day.calls, 1) * PERCENT : 0;
  return (
    <span class={`aa-ov-day${day.deploys.length ? " aa-ov-deploy" : ""}`} title={dayWords(day)}>
      <span class="aa-ov-day-bar" style={{ height: `${height}%` }}>
        <span class="aa-ov-day-bad" style={{ height: `${failed}%` }} />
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
      <h2 class="aa-ov-h">{`Calls a day, last ${page.days} days`}</h2>
      <div
        class="aa-ov-chart"
        role="img"
        aria-label={`Calls a day; the busiest day had ${peak.toLocaleString("en-US")}`}
      >
        {days.map((day) => (
          <DayColumn key={day.day} day={day} peak={peak} />
        ))}
      </div>
      <p class="aa-ov-legend">
        <span class="aa-ov-key aa-ov-key-calls" /> calls <span class="aa-ov-key aa-ov-key-bad" /> failed
        {deploys ? (
          <>
            {" "}
            <span class="aa-ov-key aa-ov-key-deploy" /> {counted(deploys, "day")} with a deploy
          </>
        ) : null}
        <span class="aa-quiet"> · CloudWatch's UTC days; point at a day for its numbers</span>
      </p>
    </section>
  );
}

function Cost({ page }: { page: FunctionPage }) {
  const parts = costParts(page);
  if (!parts.length) return null;
  return (
    <section aria-label="Cost a month">
      <h2 class="aa-ov-h">Where its cost goes</h2>
      <div class="aa-ov-split" aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.key} class={`aa-ov-part aa-ov-part-${index}`} style={{ flexGrow: part.share }} />
        ))}
      </div>
      <ul class="aa-ov-parts">
        {parts.map((part, index) => (
          <li key={part.key}>
            <span class={`aa-ov-key aa-ov-part-${index}`} />
            {`${part.label}: ${monthlyMoney(part.dollars)} (${Math.round(part.share * PERCENT)}%)`}
          </li>
        ))}
      </ul>
      <p class="aa-quiet">An estimate at list prices, from the last {page.days} days' calls and logs.</p>
    </section>
  );
}

function Unread({ page }: { page: FunctionPage }) {
  const sections = Object.entries(page.errors);
  if (!sections.length) return null;
  const said = sections.map(([section, code]) => `${section} (${code})`).join(", ");
  return <p class="aa-b-note aa-b-warn">{`Couldn't read ${said}, so the page says less about them.`}</p>;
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
      <div class="aa-ov">
        <div class="aa-ov-controls">
          <button type="button" class="aa-ghost" disabled={read.reading} onClick={read.readAgain}>
            {read.reading ? (
              "Reading…"
            ) : (
              <>
                <Icon of={RotateCw} />
                Read again
              </>
            )}
          </button>
          <a class="aa-ghost" href={report}>
            See it as a report
          </a>
          {page ? <span class="aa-quiet">{`Read ${readAgo(page.read_at)}`}</span> : null}
        </div>
        {read.error ? <p class="aa-status aa-bad">{`Couldn't read ${name}: ${read.error}`}</p> : null}
        {!page && read.reading ? (
          <p class="aa-quiet">Reading its settings, what calls it and CloudWatch's last 30 days…</p>
        ) : null}
        {page ? (
          <>
            <Cards cards={overviewCards(page)} />
            <Unread page={page} />
            <FindingCards name={name} page={page} />
            <Wired name={name} page={page} />
            <div class="aa-ov-pair">
              <CallsChart page={page} />
              <Cost page={page} />
            </div>
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}

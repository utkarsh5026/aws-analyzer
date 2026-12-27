/**
 * The Overview's side column, what the function is at a glance beside the fixes: its runs against the timeout, what
 * it's wired to (what calls it above the function, where things go below, events moving along the wires, a wire that
 * clashes with its settings in red), and where its monthly cost goes.
 */

import { Fragment } from "preact";
import type { FunctionPage, WireNode } from "../../api/function";
import { lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { type ChartDay, costParts, wireTarget } from "../../lib/overview";
import { costLead } from "../../lib/overviewCharts";
import { catalog } from "../../state";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import {
  CENTER,
  COST_BAR,
  COST_ROWS,
  GROW_RIGHT,
  NODE,
  NODE_KIND,
  NODE_NAME,
  partColour,
  Wire,
} from "../overview/Parts";
import { RunTimeChart } from "./OverviewCharts";

const PERCENT = 100;

function Node({ node, page, name }: { node: WireNode; page: FunctionPage; name: string }) {
  const href = wireTarget(node, name, page.function.arn, catalog.value?.region ?? "");
  const tone = node.tone ? ` aa-tone-${node.tone}` : "";
  const why = node.tone === "bad" ? "clashes with its settings: see the fixes" : node.detail;
  return (
    <li class={`${NODE}${tone}`} title={node.why || node.detail || node.name}>
      <span class={NODE_KIND}>{node.kind}</span>
      {href ? (
        <a class={NODE_NAME} href={href}>
          {node.name}
        </a>
      ) : (
        <span class={NODE_NAME}>{node.name}</span>
      )}
      {why ? (
        <span class="aa-ov-node-why tw:text-[.74rem] tw:text-muted tw:[.aa-tone-bad_&]:text-bad">{why}</span>
      ) : null}
    </li>
  );
}

function NodeList({ nodes, page, name }: { nodes: WireNode[]; page: FunctionPage; name: string }) {
  return (
    <ul class="tw:flex tw:flex-col tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none">
      {nodes.map((node) => (
        <Node key={`${node.kind}|${node.name}`} node={node} page={page} name={name} />
      ))}
    </ul>
  );
}

/** What calls the function, the function, and where its results, failed events and logs go, top to bottom. */
function Wired({ page, name }: { page: FunctionPage; name: string }) {
  const { wiring } = page;
  const inputsClash = wiring.inputs.some((node) => node.tone === "bad");
  const outputsBad = wiring.outputs.some((node) => node.tone === "bad" || node.tone === "warn");
  return (
    <section class={`${OV_PANEL} aa-ov-wired ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="Wired to">
      <div class={OV_PANEL_HEAD}>
        <h2>Wired to</h2>
        <span>{`${wiring.inputs.length} calling it`}</span>
      </div>
      {wiring.inputs.length ? (
        <NodeList nodes={wiring.inputs} page={page} name={name} />
      ) : (
        <p class={QUIET}>{wiring.empty}</p>
      )}
      <Wire isBad={inputsClash} />
      <div class={CENTER}>
        <span class={NODE_KIND}>Lambda function</span>
        <span class="tw:font-mono tw:font-semibold tw:overflow-hidden tw:text-ellipsis">{wiring.name}</span>
      </div>
      {wiring.outputs.length ? (
        <>
          <Wire isBad={outputsBad} />
          <NodeList nodes={wiring.outputs} page={page} name={name} />
        </>
      ) : null}
    </section>
  );
}

/** What its runs took each day, against the timeout. */
function RunTime({ page, days }: { page: FunctionPage; days: ChartDay[] }) {
  if (!page.metrics?.invocations) return null;
  return (
    <section class={`${OV_PANEL} aa-ov-runs ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Run time">
      <div class={OV_PANEL_HEAD}>
        <h2>Run time</h2>
        <span>longest and average, a day</span>
      </div>
      <RunTimeChart page={page} days={days} />
    </section>
  );
}

/** What it costs a month, as one bar of its parts, largest first. */
function Cost({ page }: { page: FunctionPage }) {
  const parts = costParts(page);
  if (!parts.length) return null;
  const total = parts.reduce((sum, part) => sum + part.dollars, 0);
  const lead = costLead(parts);
  return (
    <section class={`${OV_PANEL} aa-ov-cost ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Cost a month">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(total)} a month`}</h2>
        <span>estimate</span>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.key} style={{ flexGrow: part.share, background: partColour(index), minWidth: "3px" }} />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {parts.map((part, index) => (
          <Fragment key={part.key}>
            <i style={{ background: partColour(index) }} />
            <dt>{part.label}</dt>
            <dd title={`${Math.round(part.share * PERCENT)}% of it`}>{monthlyMoney(part.dollars)}</dd>
          </Fragment>
        ))}
      </dl>
      <p class={`${QUIET} tw:mt-2.5 tw:mb-0 tw:text-[.8rem]`}>
        {`${lead ? `${lead} ` : ""}At ${page.prices}, from ${lastDays(page)}.`}
      </p>
    </section>
  );
}

/** The side column: run time, wiring and cost. */
export function OverviewSide({ page, name, days }: { page: FunctionPage; name: string; days: ChartDay[] }) {
  return (
    <aside class="aa-ov-side tw:flex tw:flex-col tw:gap-3.5 tw:sticky tw:top-3">
      <RunTime page={page} days={days} />
      <Wired page={page} name={name} />
      <Cost page={page} />
    </aside>
  );
}

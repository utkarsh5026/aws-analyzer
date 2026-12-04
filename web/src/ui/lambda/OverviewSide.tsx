/**
 * The Overview's side column, what the function is at a glance beside the fixes: its runs against the timeout, what
 * it's wired to (what calls it above the function, where things go below, events moving along the wires, a wire that
 * clashes with its settings in red), and where its monthly cost goes.
 */

import { Fragment } from "preact";
import type { FunctionPage, WireNode } from "../../api/function";
import { monthlyMoney } from "../../lib/functionList";
import { type ChartDay, costParts, wireTarget } from "../../lib/overview";
import { costLead } from "../../lib/overviewCharts";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { RunTimeChart } from "./OverviewCharts";

const PERCENT = 100;
const WIRE_HEIGHT = 26;

const NODE = [
  "aa-ov-node tw:flex tw:flex-col tw:min-w-0 tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-paper tw:text-[.8rem] tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const NODE_KIND = [
  "aa-ov-node-kind tw:text-[.66rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.06em] tw:text-muted",
  "tw:[.aa-tone-bad_&]:text-bad tw:[.aa-tone-warn_&]:text-warn",
].join(" ");
const NODE_NAME = [
  "aa-ov-node-name tw:font-mono tw:text-[.78rem] tw:text-ink tw:overflow-hidden tw:text-ellipsis",
  "tw:whitespace-nowrap tw:no-underline tw:[&:is(a):hover]:text-accent tw:[&:is(a):hover]:underline",
].join(" ");
const CENTER = [
  "aa-ov-center tw:flex tw:flex-col tw:py-2 tw:px-3 tw:rounded-lg tw:text-[.8rem] tw:text-ink",
  "tw:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] tw:border tw:border-accent",
  "tw:[&_.aa-ov-node-kind]:text-accent",
].join(" ");
const COST_ROWS = [
  "aa-ov-cost-rows tw:grid tw:grid-cols-[10px_1fr_auto] tw:gap-x-2.5 tw:gap-y-1 tw:items-center tw:m-0",
  "tw:p-0 tw:text-[.84rem] tw:[&_i]:w-2 tw:[&_i]:h-2 tw:[&_i]:rounded-[2px] tw:[&_dd]:m-0 tw:[&_dd]:text-right",
].join(" ");
const COST_BAR = "aa-ov-cost-bar tw:flex tw:h-2.5 tw:gap-0.5 tw:my-2.5 tw:rounded-[5px] tw:overflow-hidden";
const GROW_RIGHT = [
  "tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[animation-delay:.5s]",
].join(" ");
const PART_COLOURS = [
  "var(--accent)",
  "color-mix(in srgb, var(--accent) 45%, var(--paper-2))",
  "color-mix(in srgb, var(--accent) 22%, var(--paper-2))",
  "var(--line-2)",
];

function partColour(index: number): string {
  return PART_COLOURS[Math.min(index, PART_COLOURS.length - 1)] ?? "var(--line-2)";
}

function Node({ node, name }: { node: WireNode; name: string }) {
  const href = wireTarget(node, name);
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

/** A short wire between two rows of boxes, events moving along it: red and faster when what it joins clashes. */
function Wire({ isBad }: { isBad: boolean }) {
  const colour = isBad ? "var(--bad)" : "var(--accent)";
  return (
    <svg class="aa-ov-wire tw:block tw:mx-auto" width="12" height={WIRE_HEIGHT} aria-hidden="true">
      <line x1="6" x2="6" y1="0" y2={WIRE_HEIGHT} stroke="var(--line-2)" stroke-width="1.5" />
      <line
        x1="6"
        x2="6"
        y1="0"
        y2={WIRE_HEIGHT}
        stroke={colour}
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray="2 10"
        class={`aa-ov-flow ${isBad ? "aa-bad tw:motion-safe:[animation:aa-march_.7s_linear_infinite]" : "tw:motion-safe:[animation:aa-march_1.1s_linear_infinite]"}`}
      />
    </svg>
  );
}

function NodeList({ nodes, name }: { nodes: WireNode[]; name: string }) {
  return (
    <ul class="tw:flex tw:flex-col tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none">
      {nodes.map((node) => (
        <Node key={`${node.kind}|${node.name}`} node={node} name={name} />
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
      {wiring.inputs.length ? <NodeList nodes={wiring.inputs} name={name} /> : <p class={QUIET}>{wiring.empty}</p>}
      <Wire isBad={inputsClash} />
      <div class={CENTER}>
        <span class={NODE_KIND}>Lambda function</span>
        <span class="tw:font-mono tw:font-semibold tw:overflow-hidden tw:text-ellipsis">{wiring.name}</span>
      </div>
      {wiring.outputs.length ? (
        <>
          <Wire isBad={outputsBad} />
          <NodeList nodes={wiring.outputs} name={name} />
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
        {`${lead ? `${lead} ` : ""}At ${page.prices}, from the last ${page.days} days.`}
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

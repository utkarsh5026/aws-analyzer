/**
 * One Lambda run on a page of its own (`#/lambda_functions/@run/<request id>?function=orders-etl`): what happened in
 * a sentence, the trip its event took, the code it went through beside what it logged, why this run and not the
 * others, and what to do. The run and its log are read first and drawn at once; its code and the other runs fill in
 * after them. Everything here only reads.
 */

import { Bot, ChevronLeft, ChevronRight, Link2, RotateCw } from "lucide-preact";
import type { RunPage as RunPageData, RunSide, RunsAround } from "../../../api/run";
import type { Service } from "../../../api/types";
import { ActionsContext, copyText, Prose } from "../../../blocks/actions";
import type { Action } from "../../../blocks/types";
import { CODE_TAB, functionPage, LOGS_TAB, pageForAction } from "../../../lib/pages";
import type { Route } from "../../../lib/route";
import { agentText, isFailed, runPage, runReadAddress, shortRun } from "../../../lib/runPage";
import { memoryUsed, runTime } from "../../../lib/runs";
import { ServiceIcon } from "../../bits";
import { Icon } from "../../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PAGETITLE, QUIET } from "../../look";
import { Trouble } from "../../nim/Said";
import { type VerdictLink, VerdictPanel } from "../../overview/Parts";
import { clock, StatusPill } from "../../RunsTab";
import { Waiting } from "../../scenes/Scene";
import { type Read, useRead } from "../../useRead";
import { RunCodePanel } from "./RunCodePanel";
import { RunCompare } from "./RunCompare";
import { RunLogPanel } from "./RunLogPanel";
import { TimeRibbon } from "./TimeRibbon";
import { Trip } from "./Trip";

const BENCH = [
  "aa-run-bench tw:grid tw:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start",
  "tw:@max-[900px]:grid-cols-[minmax(0,1fr)]",
].join(" ");

interface Reads {
  page: RunPageData;
  side: Read<RunSide>;
  around: Read<RunsAround>;
}

function runFacts(page: RunPageData): string {
  const { run } = page;
  const ran = run.duration_ms === null ? "" : `ran ${runTime(run.duration_ms)} of its ${page.timeout_s} s`;
  const facts = [clock(run.start), ran, memoryUsed(run), run.cold ? "cold start" : "warm start", run.version ?? ""];
  return facts.filter(Boolean).join(" · ");
}

function BesideLink({ page, requestId, by }: { page: RunPageData; requestId: string; by: -1 | 1 }) {
  const says = by < 0 ? "The failed run before this one" : "The failed run after this one";
  const drawing = <Icon of={by < 0 ? ChevronLeft : ChevronRight} alone />;
  if (!requestId) {
    return (
      <button type="button" class={GHOST} disabled aria-label={says} title={`${says}: none in the day read`}>
        {drawing}
      </button>
    );
  }
  return (
    <a class={GHOST} href={runPage(page.function, requestId)} aria-label={says} title={says}>
      {drawing}
    </a>
  );
}

/** This page's address without the token the first one carried. */
function pageLink(): string {
  return `${location.origin}${location.pathname}${location.hash}`;
}

function Tools({ page, side, around }: Reads) {
  return (
    <span class="tw:ml-auto tw:flex tw:flex-wrap tw:gap-2">
      <button type="button" class={GHOST} onClick={() => copyText(pageLink())} title="Copy this page's address">
        <Icon of={Link2} />
        Copy link
      </button>
      <button
        type="button"
        class={`${GHOST} aa-run-agent`}
        disabled={side.reading}
        onClick={() => copyText(agentText(page, side.data))}
        title="Copy what happened, the code and the log as text, to paste into a coding agent. Check it first: a log can hold customer data"
      >
        <Icon of={Bot} />
        Copy for my coding agent
      </button>
      <BesideLink page={page} requestId={around.data?.failed_before ?? ""} by={-1} />
      <BesideLink page={page} requestId={around.data?.failed_after ?? ""} by={1} />
    </span>
  );
}

function Head({ service, route, reads }: { service: Service; route: Route; reads: Reads | null }) {
  const name = route.args.function ?? "";
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › "}
        <a href={functionPage(name)}>{name}</a>
        {" › "}
        <a href={functionPage(name, LOGS_TAB)}>runs</a>
        {" › one run"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code title={route.name}>{shortRun(route.name)}</code>
        {reads ? <StatusPill run={reads.page.run} /> : null}
        {reads ? <Tools {...reads} /> : null}
      </h1>
      {reads ? <p class={`${QUIET} tw:m-0`}>{runFacts(reads.page)}</p> : null}
    </div>
  );
}

function verdictLinks(page: RunPageData, side: RunSide | null): VerdictLink[] {
  const code = side?.code;
  if (code?.line && code.lines.length) {
    const place = { file: code.file, line: String(code.line) };
    return [{ label: `Open line ${code.line}`, href: functionPage(page.function, CODE_TAB, place), isPrimary: true }];
  }
  return [
    {
      label: "Open in Logs",
      href: functionPage(page.function, LOGS_TAB, { request: page.run.request_id }),
      isPrimary: false,
    },
  ];
}

function WhatToDo({ side }: { side: RunSide }) {
  if (!side.steps.length && !side.left_behind) return null;
  return (
    <section class={`${OV_PANEL} aa-run-todo`} aria-label="What to do">
      <div class={OV_PANEL_HEAD}>
        <h2>What to do</h2>
      </div>
      <p class="tw:mt-0 tw:mb-2 tw:text-[.88rem]">
        <Prose parts={side.means} />
      </p>
      <ol class="tw:m-0 tw:pl-5 tw:text-[.88rem] tw:flex tw:flex-col tw:gap-1">
        {side.steps.map((step, index) => (
          <li key={index}>
            <Prose parts={step} />
          </li>
        ))}
      </ol>
      {side.left_behind ? (
        <p class={`${B_NOTE} aa-b-warn tw:mt-3 tw:mb-0`}>
          <strong class="tw:font-semibold">Clean up after this one. </strong>
          {side.left_behind}
        </p>
      ) : null}
    </section>
  );
}

/** A part still being read, or why it couldn't be. */
function PartState({ read, what }: { read: Read<unknown>; what: string }) {
  if (read.error) return <p class={`${B_NOTE} aa-b-warn`}>{`${what} couldn't be read: ${read.error}`}</p>;
  return read.data ? null : <p class={`${OV_PANEL} ${QUIET}`}>{`Reading ${what.toLowerCase()}…`}</p>;
}

function Body({ page, side, around }: Reads) {
  return (
    <div class={`${OV} tw:@container`}>
      <VerdictPanel verdict={side.data?.verdict ?? page.verdict} links={verdictLinks(page, side.data)} />
      {side.data ? <Trip page={page} side={side.data} /> : null}
      <div class={`${BENCH} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
        {side.data ? (
          <RunCodePanel page={page} side={side.data} />
        ) : (
          <PartState read={side} what="Its code and what called it" />
        )}
        <RunLogPanel page={page} side={side.data} />
      </div>
      <TimeRibbon page={page} />
      {side.data ? <WhatToDo side={side.data} /> : null}
      {around.data ? (
        <RunCompare page={page} around={around.data} />
      ) : (
        <PartState read={around} what="The other runs of that day" />
      )}
    </div>
  );
}

function useLambdaActions(service: Service, name: string) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const place = pageForAction(name, action);
    if (place) location.hash = place;
  };
  return { offered, run, pageFor: (action: Action) => pageForAction(name, action) };
}

export function RunPage({ service, route }: { service: Service; route: Route }) {
  const first = useRead<RunPageData>(runReadAddress(route, ""));
  const side = useRead<RunSide>(first.data ? runReadAddress(route, "story") : null);
  const around = useRead<RunsAround>(first.data ? runReadAddress(route, "compare") : null);
  const actions = useLambdaActions(service, route.args.function ?? "");
  const reads = first.data ? { page: first.data, side, around } : null;
  const canChange = first.data && first.data.run.duration_ms === null && !isFailed(first.data.run);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} route={route} reads={reads} />
      {route.args.function ? null : <Trouble>This address doesn't say which function the run is of.</Trouble>}
      {first.error ? <Trouble>{first.error}</Trouble> : null}
      {first.reading && !first.data ? <Waiting service={service.key}>Reading the run…</Waiting> : null}
      {canChange ? (
        <button type="button" class={GHOST} disabled={first.reading} onClick={first.readAgain}>
          <Icon of={RotateCw} />
          Read it again
        </button>
      ) : null}
      {reads ? <Body {...reads} /> : null}
    </ActionsContext.Provider>
  );
}

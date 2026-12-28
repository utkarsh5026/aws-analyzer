/**
 * One execution on a page of its own (`#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline`), for a tab beside
 * the list it came from, in three tabs (view=). Logs (live/LiveLogs.tsx) is what everything it called wrote, on one
 * clock, live while it runs; it's what a running execution opens on. Steps is laid out for a wide screen: the verdict and its numbers across the top, then the path it
 * took through the flow, which stays in view on the left, beside where its time went and the step picked (its tries
 * and log next to its input and output), then what to know and the execution's own input and output beside the
 * commands to copy. Nothing is behind a view to switch: a click on a state or a row picks its step, j and k go through the steps,
 * and the step (step=) is in the address. Compare (CompareView.tsx) puts it beside the last that succeeded, or the
 * execution picked (other=). It reads what the Executions tab's inspector reads, by the same address.
 */

import { ChevronLeft, ChevronRight, ExternalLink, List, RotateCcw, RotateCw } from "lucide-preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { ExecutionView, PageExecution, StepDetail } from "../../api/stepfunctions";
import type { Service } from "../../api/types";
import { ActionsContext, CopyButton, copyText } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { daysOf } from "../../lib/apiPage";
import type { DayWindow } from "../../lib/dayWindow";
import {
  besideOther,
  COMPARE_VIEW,
  canTellEnd,
  EXECUTION_TABS,
  executionReadAddress,
  LOGS_VIEW,
  onStep,
  onView,
  runWords,
  STEPS_VIEW,
  slowestStep,
  stepBeside,
  viewOf,
} from "../../lib/executionPage";
import { noOutputWords, pickedStep, startedWords, stepNamed, tookSeconds } from "../../lib/executions";
import { STEPFUNCTIONS_READS } from "../../lib/freshness";
import {
  executionRoute,
  machineLabelFor,
  machinePage,
  machinePageForAction,
  secondsWords,
  shareWords,
} from "../../lib/machinePage";
import type { Route } from "../../lib/route";
import { startPage } from "../../lib/startExecution";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import {
  B_NOTE,
  CRUMBS,
  GHOST,
  HEAD,
  OV,
  OV_ENTER,
  OV_PANEL,
  OV_PANEL_HEAD,
  PAGETABS,
  PAGETITLE,
  QUIET,
  STATUS,
} from "../look";
import { Trouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { Counted, Fixes, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { readAfresh, useRead } from "../useRead";
import { CompareView } from "./CompareView";
import { InputOutput, RunningMark, StatusPill } from "./ExecutionParts";
import { LiveLogs } from "./live/LiveLogs";
import { ReplayGraph } from "./ReplayGraph";
import { CommandsView, StepCard, verdictLinks } from "./StepCard";
import { useMachineActions } from "./useMachineActions";
import { useStillRunning, useUpToDate } from "./useUpToDate";
import { WaterfallRows } from "./Waterfall";

const GRAPH_HEIGHT = "clamp(420px, calc(100vh - 262px), 860px)";

const BENCH = [
  "aa-sfn-bench tw:grid tw:grid-cols-[clamp(340px,30%,540px)_minmax(0,1fr)] tw:gap-4.5 tw:items-start",
  "tw:@max-[900px]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const PATH = `${OV_PANEL} aa-sfn-path tw:sticky tw:top-3 tw:@max-[900px]:static`;
const HALVES = [
  "aa-sfn-halves tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start",
  "tw:@max-[900px]:grid-cols-[minmax(0,1fr)]",
].join(" ");

interface StepPick {
  step: StepDetail | undefined;
  pick: (step: StepDetail | undefined) => void;
}

interface HeadProps {
  service: Service;
  route: Route;
  view: ExecutionView | null;
  /** It as the newest read of either tab found it. */
  execution: PageExecution | undefined;
  tab: string;
}

function Head({ service, route, view, execution, tab }: HeadProps) {
  const machine = view?.machine ?? route.args.machine ?? "";
  const days = daysOf(route.args);
  const reference = route.args.ref || `${machine}/${route.name}`;
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {machine ? (
          <>
            {" › "}
            <a href={machinePage(machine, "", days)}>{machine}</a>
          </>
        ) : null}
        {" › one execution"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{route.name}</code>
        {execution ? <StatusPill status={execution.status} /> : null}
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this execution in a notebook cell"
          onClick={() => copyText(`ui.execution('${reference}')`)}
        >
          Copy as cell
        </button>
        {execution && canTellEnd(execution) ? (
          <KeepMePosted
            thing={{ kind: "execution", parts: [execution.arn] }}
            isOpened
            onEnded={() => readAfresh(STEPFUNCTIONS_READS)}
          />
        ) : null}
      </h1>
      <nav class={PAGETABS} aria-label={`${route.name}'s tabs`}>
        {EXECUTION_TABS.map((each) => (
          <a
            key={each.key}
            class={each.key === tab ? "aa-on" : ""}
            aria-current={each.key === tab ? "page" : undefined}
            href={onView(route, each.key)}
            title={each.about}
          >
            {each.title}
          </a>
        ))}
      </nav>
    </div>
  );
}

function Controls(props: { route: Route; view: ExecutionView | null; reading: boolean; onRead: () => void }) {
  const { route, view, reading, onRead } = props;
  const machine = view?.machine ?? route.args.machine ?? "";
  const listed = route.args.ref || route.name;
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {machine ? (
        <a class={GHOST} href={executionRoute(machine, listed, daysOf(route.args))}>
          <Icon of={List} />
          {`${machine}'s executions`}
        </a>
      ) : null}
      {view ? (
        <a
          class={`${GHOST} aa-sfn-again`}
          href={startPage(view.machine, view.execution, daysOf(route.args))}
          title="Start a new execution with this one's input: you see and edit it first"
        >
          <Icon of={RotateCcw} />
          Start again
        </a>
      ) : null}
      {view ? <CopyButton text={view.execution.arn} label="Copy ARN" /> : null}
      {view?.console ? (
        <a class={GHOST} href={view.console} target="_blank" rel="noreferrer noopener">
          Console <Icon of={ExternalLink} size={12} />
        </a>
      ) : null}
      <span class="tw:ml-auto" />
      {view ? <span class={QUIET}>{`Read ${readAgo(view.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
    </div>
  );
}

function Strip({ view }: { view: ExecutionView }) {
  const execution = view.execution;
  const took = tookSeconds(execution, Date.parse(view.read_at));
  const slowest = slowestStep(view.steps);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={execution.status === "RUNNING" ? "Running for" : "Took"}>
        <dd>{secondsWords(took)}</dd>
      </Stat>
      <Stat label="Steps">
        <dd>
          <Counted value={view.steps_taken} format={whole} />
          <small>entered</small>
        </dd>
      </Stat>
      <Stat label="Retries">
        <dd>
          <Counted value={view.retries} format={whole} />
        </dd>
      </Stat>
      {slowest && took ? (
        <Stat label={`Slowest step, ${slowest.name}`}>
          <dd>
            {secondsWords(slowest.seconds)}
            <small>{shareWords((slowest.seconds ?? 0) / took)}</small>
          </dd>
        </Stat>
      ) : null}
      <Stat label="Started">
        <dd>
          {startedWords(execution.start)}
          <small>{execution.start ? readAgo(execution.start) : ""}</small>
        </dd>
      </Stat>
      {execution.redrives ? (
        <Stat label="Redriven">
          <dd>{`${execution.redrives}×`}</dd>
        </Stat>
      ) : null}
    </dl>
  );
}

function PathPanel({ view, picks, days }: { view: ExecutionView; picks: StepPick; days: DayWindow }) {
  if (!view.graph?.nodes.length) return null;
  return (
    <section class={`${PATH} tw:flex tw:flex-col tw:gap-2.5`} aria-label="The path it took">
      <div class={OV_PANEL_HEAD}>
        <h2>The path it took</h2>
        <span>click a state for its step</span>
      </div>
      <ReplayGraph
        view={view}
        graph={view.graph}
        picked={picks.step?.name ?? ""}
        onPick={(name) => picks.pick(stepNamed(view.steps, name))}
        height={GRAPH_HEIGHT}
        detail={picks.step ? <StepCard view={view} step={picks.step} days={days} /> : null}
      />
    </section>
  );
}

function TimePanel({ view, picks }: { view: ExecutionView; picks: StepPick }) {
  return (
    <section class={`${OV_PANEL} aa-sfn-time`} aria-label="Where its time went">
      <div class={OV_PANEL_HEAD}>
        <h2>Where its time went</h2>
        <span>{`${secondsWords(view.marks.seconds)} · click a row for its step`}</span>
      </div>
      <WaterfallRows
        marks={view.marks}
        picked={picks.step?.name ?? ""}
        onPick={(name) => picks.pick(stepNamed(view.steps, name))}
      />
      <p class="tw:m-0 tw:mt-1 tw:text-[.74rem] tw:text-muted">
        green ran · red failed · amber a try that was retried · hatched waiting to retry · <RunningMark /> still running
      </p>
      {view.steps_left_out ? (
        <p class={QUIET}>{`The first ${view.steps.length} steps are listed; ${view.steps_left_out} more aren't.`}</p>
      ) : null}
    </section>
  );
}

function StepPanel({ view, picks, days }: { view: ExecutionView; picks: StepPick; days: DayWindow }) {
  const step = picks.step;
  if (!step) return null;
  const earlier = stepBeside(view.steps, step, -1);
  const later = stepBeside(view.steps, step, 1);
  const place = view.steps.findIndex((each) => each.index === step.index) + 1;
  const words = [`Step ${place} of ${view.steps.length}`, runWords(view.steps, step)].filter(Boolean).join(" · ");
  return (
    <section class={`${OV_PANEL} aa-sfn-picked`} aria-label="The step picked">
      <div class="tw:flex tw:items-center tw:gap-1 tw:mb-2.5">
        <h2 class="tw:m-0 tw:mr-auto tw:text-[.78rem] tw:font-normal tw:text-muted">{words}</h2>
        <button
          type="button"
          class={GHOST}
          disabled={!earlier}
          aria-label="The step before"
          title="The step before (k)"
          onClick={() => picks.pick(earlier)}
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <button
          type="button"
          class={GHOST}
          disabled={!later}
          aria-label="The step after"
          title="The step after (j)"
          onClick={() => picks.pick(later)}
        >
          <Icon of={ChevronRight} alone />
        </button>
      </div>
      <StepCard view={view} step={step} days={days} />
    </section>
  );
}

function DataPanel({ view }: { view: ExecutionView }) {
  return (
    <section class={`${OV_PANEL} aa-sfn-io`} aria-label="The execution's input and output">
      <div class={OV_PANEL_HEAD}>
        <h2>The execution's input and output</h2>
      </div>
      <InputOutput
        of={view.execution.name}
        input={{ ...view.input, empty: "It started with no input." }}
        output={{ ...view.output, empty: noOutputWords(view.execution.status) }}
      />
    </section>
  );
}

function useStepKeys(steps: StepDetail[], picks: StepPick) {
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.closest("input, textarea, select, [contenteditable]");
      if (isTyping || event.metaKey || event.ctrlKey || event.altKey || !picks.step) return;
      const by = event.key === "j" ? 1 : event.key === "k" ? -1 : 0;
      const next = by ? stepBeside(steps, picks.step, by) : undefined;
      if (next) {
        event.preventDefault();
        picks.pick(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [steps, picks.step]);
}

function Body({ view, route, offered }: { view: ExecutionView; route: Route; offered: Set<string> }) {
  const days = daysOf(route.args);
  const names = [view.machine];
  const picks: StepPick = {
    step: pickedStep(view.steps, route.args.step ?? ""),
    pick: (step) => {
      if (step) location.replace(onStep(route, String(step.index)));
    },
  };
  useStepKeys(view.steps, picks);
  return (
    <div class="tw:@container tw:flex tw:flex-col tw:gap-4.5">
      <VerdictPanel
        verdict={view.verdict}
        findings={view.findings}
        links={verdictLinks(view, days, onView(route, COMPARE_VIEW))}
      />
      <Strip view={view} />
      {view.partial ? (
        <p class={`${B_NOTE} aa-b-warn`}>
          {`Its history was read up to ${view.events.toLocaleString("en-US")} events, so later steps may be missing.`}
        </p>
      ) : null}
      {view.steps.length ? (
        <div class={view.graph?.nodes.length ? BENCH : ""}>
          <PathPanel view={view} picks={picks} days={days} />
          <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
            <TimePanel view={view} picks={picks} />
            <StepPanel view={view} picks={picks} days={days} />
          </div>
        </div>
      ) : null}
      <div class={HALVES}>
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          {view.findings.length ? (
            <Fixes
              findings={view.findings}
              passing={[]}
              empty=""
              offered={offered}
              pageFor={(action) => machinePageForAction(names, action, days)}
              labelFor={machineLabelFor}
            />
          ) : null}
          <DataPanel view={view} />
        </div>
        <section class={`${OV_PANEL} aa-sfn-commands`} aria-label="Commands to copy">
          <CommandsView view={view} />
        </section>
      </div>
    </div>
  );
}

interface StepsProps {
  route: Route;
  view: ExecutionView | null;
  read: { error: string; reading: boolean };
  offered: Set<string>;
  onRead: () => void;
}

function StepsTab({ route, view, read, offered, onRead }: StepsProps) {
  return (
    <>
      <Controls route={route} view={view} reading={read.reading} onRead={onRead} />
      {read.error ? <Trouble>{`Couldn't read ${route.name}: ${read.error}`}</Trouble> : null}
      {!view && read.reading ? <Waiting service="stepfunctions">Reading its history, step by step…</Waiting> : null}
      {view ? <Body key={view.execution.arn} view={view} route={route} offered={offered} /> : null}
    </>
  );
}

interface CompareTabProps {
  route: Route;
  view: ExecutionView | null;
  offered: Set<string>;
  onRead: () => void;
}

function CompareTab({ route, view, offered, onRead }: CompareTabProps) {
  const machine = route.args.machine ?? "";
  const days = daysOf(route.args);
  const execution = { name: route.name, arn: route.args.ref ?? "", start: route.args.started ?? null };
  const openState = (name: string) => {
    const step = view ? stepNamed(view.steps, name) : undefined;
    location.hash = onView({ ...route, args: { ...route.args, step: step ? String(step.index) : "" } }, STEPS_VIEW);
  };
  return (
    <>
      <Controls route={route} view={view} reading={false} onRead={onRead} />
      <section class={OV_PANEL} aria-label="Beside another execution">
        <CompareView
          ask={{ machine, execution, other: route.args.other ?? "", days }}
          onOther={(other) => location.replace(besideOther(route, other))}
          onState={openState}
          fixPlace={{
            offered,
            pageFor: (action) => machinePageForAction([machine], action, days),
            labelFor: machineLabelFor,
          }}
        />
      </section>
    </>
  );
}

/** The page of the execution `route` names. */
export function ExecutionPage({ service, route }: { service: Service; route: Route }) {
  const [live, setLive] = useState<PageExecution>();
  const [opened, setOpened] = useState("");
  const base = executionReadAddress(route);
  const isOnLogs = route.args.view === LOGS_VIEW || (!route.args.view && opened === LOGS_VIEW);
  const wanted = isOnLogs ? null : base;
  const read = useRead<ExecutionView>(wanted);
  const view = read.data;
  const hasEnded = view !== null && view.execution.status !== "RUNNING";
  const execution = hasEnded ? view.execution : (live ?? view?.execution);
  const status = execution?.status;
  const tab = route.args.view ? viewOf(route, status) : opened || viewOf(route, status);
  useLayoutEffect(() => {
    if (tab && !opened) setOpened(tab);
  }, [tab, opened]);
  useStillRunning(base ?? "", view);
  useUpToDate(view?.read_at, `${base} ${tab}`);
  useLayoutEffect(() => {
    if (live) readAfresh(STEPFUNCTIONS_READS);
  }, [live?.status]);
  const machine = view?.machine ?? route.args.machine ?? "";
  const actions = useMachineActions(service, [machine], daysOf(route.args));
  const readItAgain = () => readAfresh(STEPFUNCTIONS_READS);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} route={route} view={view} execution={execution} tab={tab} />
      <div class={`${OV} aa-sfn aa-sfn-execution`}>
        {base ? null : (
          <p class={`${STATUS} aa-bad`}>
            This address doesn't say which state machine the execution is of: open it from the state machine's
            Executions tab.
          </p>
        )}
        {base && tab === LOGS_VIEW ? (
          <LiveLogs key={route.name} route={route} onStatus={setLive} />
        ) : base && tab === COMPARE_VIEW ? (
          <CompareTab route={route} view={view} offered={actions.offered} onRead={readItAgain} />
        ) : (
          <StepsTab route={route} view={view} read={read} offered={actions.offered} onRead={readItAgain} />
        )}
      </div>
    </ActionsContext.Provider>
  );
}

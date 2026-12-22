/**
 * One execution inspected, beside the Executions tab's list (GET /api/stepfunctions/execution?machine=&ref=,
 * server/sfn_executions.py): its status and name with ‹ › to the executions beside it in the list, a verdict that
 * says where it failed and why (or where it is now, or how it went), its numbers in one line, then four views:
 * Steps (its waterfall, a row per state, and the step picked: its tries, error, input and output, and for a failed
 * Lambda step that run's log), Graph (the path it took through the flow, which Replay plays, a state opening its step), Input & output
 * (the execution's own) and Commands (redrive it, start it again, read its history: to copy, never run here).
 */

import { ChevronLeft, ChevronRight, ExternalLink, Footprints, Play, Repeat, Timer, Workflow } from "lucide-preact";
import { useState } from "preact/hooks";
import type { ExecutionView, FlowLayout, PageExecution, StepDetail } from "../../api/stepfunctions";
import { CopyButton } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { lambdaRunRoute } from "../../lib/apiTabs";
import { startedExecutionRoute } from "../../lib/callees";
import { EXECUTION_VIEWS, pickedStep, retriesOf, toneOf, tookSeconds } from "../../lib/executions";
import { secondsWords } from "../../lib/machinePage";
import { pageRoute } from "../../lib/route";
import { Command, PANEL } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { RunLog } from "../lambda/RunLog";
import { B_NOTE, GHOST, QUIET, SEG, STATUS } from "../look";
import { Fixes, GROUP, VerdictPanel } from "../overview/Parts";
import { useRead } from "../useRead";
import { CalleeName } from "./CalleeName";
import { DataBox, PartHead, StatusPill } from "./ExecutionParts";
import { ReplayGraph } from "./ReplayGraph";
import { WaterfallRows } from "./Waterfall";

const FACTS = [
  "aa-sfn-facts tw:flex tw:flex-wrap tw:gap-x-5 tw:gap-y-1.5 tw:m-0 tw:text-[.82rem] tw:text-muted",
  "tw:[&_b]:text-ink tw:[&_b]:font-semibold tw:[&_b]:[font-variant-numeric:tabular-nums]",
  "tw:[&>span]:inline-flex tw:[&>span]:items-center tw:[&>span]:gap-1.5",
].join(" ");
const TRY = [
  "aa-sfn-try tw:flex tw:items-start tw:gap-2.5 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:text-[.8rem]",
  "tw:[&+&]:mt-1 tw:bg-paper tw:[&.aa-t-bad]:bg-bad-soft",
].join(" ");
const STEP_CARD = "aa-sfn-step tw:mt-3 tw:pt-3.5 tw:border-t tw:border-line tw:flex tw:flex-col tw:gap-3.5";
const WHY = [
  "aa-sfn-why tw:m-0 tw:py-2 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:text-bad tw:text-[.82rem]",
  "tw:font-mono tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

interface Picks {
  /** The page's days, which its links to other pages keep. */
  days: number;
  view: string;
  step: string;
  set: (change: { view?: string; step?: string; execution?: string }) => void;
}

/** Where a fix's call goes on the page, and what its link says (the tab's Fixes). */
export interface FixPlace {
  pageFor: (action: Action) => string | null;
  labelFor: (action: Action) => string;
  offered: Set<string>;
}

function Head(props: {
  view: ExecutionView;
  before: PageExecution | undefined;
  after: PageExecution | undefined;
  picks: Picks;
}) {
  const { view, before, after, picks } = props;
  const execution = view.execution;
  return (
    <div class="aa-sfn-ins-head tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap">
      <StatusPill status={execution.status} />
      <h3 class="tw:m-0 tw:font-mono tw:text-[1.02rem] tw:font-semibold tw:min-w-0 tw:break-all">{execution.name}</h3>
      <span class="tw:ml-auto tw:inline-flex tw:gap-1">
        <button
          type="button"
          class={GHOST}
          disabled={!before}
          aria-label="The newer execution"
          title="The newer execution (k)"
          onClick={() => before && picks.set({ execution: before.name, step: "" })}
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <button
          type="button"
          class={GHOST}
          disabled={!after}
          aria-label="The older execution"
          title="The older execution (j)"
          onClick={() => after && picks.set({ execution: after.name, step: "" })}
        >
          <Icon of={ChevronRight} alone />
        </button>
      </span>
    </div>
  );
}

function Facts({ view }: { view: ExecutionView }) {
  const execution = view.execution;
  const started = execution.start ? new Date(execution.start).toLocaleString("en-GB") : "—";
  return (
    <p class={FACTS}>
      <span>
        <Icon of={Timer} size={14} />
        <b>{secondsWords(tookSeconds(execution, Date.parse(view.read_at)))}</b>
        {execution.status === "RUNNING" ? "so far" : "took"}
      </span>
      <span>
        <Icon of={Footprints} size={14} />
        <b>{view.steps_taken.toLocaleString("en-US")}</b>
        {view.steps_taken === 1 ? "step" : "steps"}
      </span>
      <span>
        <Icon of={Repeat} size={14} />
        <b>{view.retries.toLocaleString("en-US")}</b>
        {view.retries === 1 ? "retry" : "retries"}
      </span>
      {execution.redrives ? (
        <span>
          <b>{execution.redrives}</b>
          {execution.redrives === 1 ? "redrive" : "redrives"}
        </span>
      ) : null}
      <span>{`started ${started}`}</span>
    </p>
  );
}

function ViewBar({ view, picks, onReplay }: { view: ExecutionView; picks: Picks; onReplay: () => void }) {
  return (
    <div class="tw:flex tw:items-center tw:gap-2 tw:flex-wrap">
      <fieldset class={SEG} aria-label="What to show of the execution">
        {EXECUTION_VIEWS.map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === picks.view ? "aa-on" : ""}
            aria-pressed={each.key === picks.view}
            onClick={() => picks.set({ view: each.key })}
          >
            {each.label}
          </button>
        ))}
      </fieldset>
      <span class="tw:ml-auto tw:inline-flex tw:gap-1.5">
        {view.steps.length && picks.view !== "graph" ? (
          <button type="button" class={GHOST} title="Watch it go through its states" onClick={onReplay}>
            <Icon of={Play} size={12} />
            Replay
          </button>
        ) : null}
        <CopyButton text={view.execution.arn} label="Copy ARN" />
        {view.console ? (
          <a class={GHOST} href={view.console} target="_blank" rel="noreferrer noopener">
            Console
            <Icon of={ExternalLink} size={12} />
          </a>
        ) : null}
      </span>
    </div>
  );
}

function Tries({ step }: { step: StepDetail }) {
  if (!step.attempts.length) return null;
  return (
    <div>
      <PartHead title={step.attempts.length > 1 ? `${step.attempts.length} tries` : "1 try"} />
      {step.attempts.map((attempt) => {
        const tone = toneOf(attempt.outcome === "timed out" ? "TIMED_OUT" : attempt.outcome);
        return (
          <div key={attempt.number} class={`${TRY} aa-t-${tone}`}>
            <b class="tw:w-12 tw:shrink-0 tw:font-semibold">{`Try ${attempt.number}`}</b>
            <span class="tw:w-24 tw:shrink-0 tw:text-muted tw:[font-variant-numeric:tabular-nums]">
              {`+${secondsWords(attempt.offset)}`}
            </span>
            <span class="tw:w-16 tw:shrink-0 tw:[font-variant-numeric:tabular-nums]">
              {secondsWords(attempt.seconds)}
            </span>
            <span class={`tw:min-w-0 tw:flex-1 ${tone === "bad" ? "tw:text-bad" : "tw:text-muted"}`}>
              {attempt.error ? <code class="tw:font-semibold">{attempt.error}</code> : attempt.outcome}
              {attempt.cause ? <span class="tw:block tw:text-[.76rem] tw:break-all">{attempt.cause}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function LambdaRun({ view, step }: { view: ExecutionView; step: StepDetail }) {
  const isFailed = view.marks.failed_step?.state === step.name;
  if (!step.function) return null;
  const route = step.request_id
    ? lambdaRunRoute(step.function, step.request_id)
    : pageRoute("lambda_functions", "function", step.function);
  return (
    <div>
      <PartHead title={`${step.function}'s run`}>
        <a class={GHOST} href={route}>
          {step.request_id ? "Open in Logs" : "Open the function"}
          <Icon of={ExternalLink} size={12} />
        </a>
      </PartHead>
      {isFailed && view.lambda_run ? <RunLog run={view.lambda_run} /> : null}
      {isFailed && !view.lambda_run && view.lambda_note ? (
        <p class={QUIET}>{`Its log lines couldn't be shown here: ${view.lambda_note}.`}</p>
      ) : null}
      {!isFailed && step.request_id ? <p class={QUIET}>{`Request ID ${step.request_id}`}</p> : null}
    </div>
  );
}

function WhatItCalled({ step, days }: { step: StepDetail; days: number }) {
  const shown = step.calls.filter((callee) => callee.kind !== "function" || callee.name !== step.function);
  if (!shown.length) return null;
  return (
    <div class="aa-sfn-called">
      <PartHead title="What it called" />
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5">
        {shown.map((callee) => {
          const started = startedExecutionRoute(callee, days);
          return (
            <li
              key={`${callee.kind}|${callee.reference}|${callee.chosen_by}`}
              class="tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap"
            >
              <CalleeName callee={callee} days={days} />
              <span class="tw:text-[.76rem] tw:text-muted">
                {[callee.name ? callee.title : "", callee.action].filter(Boolean).join(" · ")}
              </span>
              {started ? (
                <a class={GHOST} href={started}>
                  Open the execution it started
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function whyWords(step: StepDetail): string {
  if (!step.cause) return step.error;
  if (!step.error || step.cause.startsWith(step.error)) return step.cause;
  return `${step.error}: ${step.cause}`;
}

function StepCard({ view, step, days }: { view: ExecutionView; step: StepDetail; days: number }) {
  const retries = retriesOf(step);
  return (
    <section class={STEP_CARD} aria-label={`The step ${step.name}`}>
      <div class="tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap">
        <StatusPill status={step.status} />
        <h4 class="tw:m-0 tw:font-mono tw:text-[.92rem] tw:font-semibold">{step.name}</h4>
        <span class="tw:text-muted tw:text-[.8rem]">
          {[
            step.type,
            `entered at +${secondsWords(step.offset)}`,
            `took ${secondsWords(step.seconds)}`,
            retries ? `${retries} ${retries === 1 ? "retry" : "retries"}` : "",
            step.items !== null ? `${step.items.toLocaleString("en-US")} items` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {step.error || step.cause ? <p class={WHY}>{whyWords(step)}</p> : null}
      <Tries step={step} />
      <LambdaRun view={view} step={step} />
      <WhatItCalled step={step} days={days} />
      <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-3.5">
        <DataBox title="Input" text={step.input} cut={step.cut} empty="The history kept no input for it." />
        <DataBox
          title="Output"
          text={step.output}
          cut={step.cut}
          empty={step.status === "running" ? "Still running." : "No output: it didn't finish with one."}
        />
      </div>
    </section>
  );
}

function StepsView({ view, picks }: { view: ExecutionView; picks: Picks }) {
  const step = pickedStep(view.steps, picks.step);
  if (!view.marks.steps.length && !view.steps.length) {
    return <p class={QUIET}>No step has started yet: its history holds only its start.</p>;
  }
  const pickByName = (name: string) => {
    const matching = view.steps.filter((each) => each.name === name);
    const failed = matching.filter((each) => each.status === "failed");
    const chosen = failed.at(-1) ?? matching[0];
    if (chosen) picks.set({ step: String(chosen.index) });
  };
  return (
    <>
      <PartHead title="Where its time went">{`${secondsWords(view.marks.seconds)} · click a row for its step`}</PartHead>
      <WaterfallRows marks={view.marks} picked={step?.name ?? ""} onPick={pickByName} />
      <p class="tw:m-0 tw:mt-1 tw:text-[.74rem] tw:text-muted">
        green ran · red failed · amber a try that was retried · hatched waiting to retry · orange still running
      </p>
      {view.steps_left_out ? (
        <p class={QUIET}>{`The first ${view.steps.length} steps are listed; ${view.steps_left_out} more aren't.`}</p>
      ) : null}
      {step ? <StepCard view={view} step={step} days={picks.days} /> : null}
    </>
  );
}

function GraphView(props: { view: ExecutionView; graph: FlowLayout; picks: Picks; asked: number }) {
  const { view, graph, picks, asked } = props;
  const step = pickedStep(view.steps, picks.step);
  return (
    <>
      <ReplayGraph
        view={view}
        graph={graph}
        asked={asked}
        picked={step?.name ?? ""}
        onPick={(name) => {
          const found = view.steps.find((each) => each.name === name);
          picks.set({ view: "steps", step: found ? String(found.index) : "" });
        }}
      />
      <p class="tw:m-0 tw:text-[.8rem] tw:text-muted">Click a state for its step.</p>
    </>
  );
}

function InputOutputView({ view }: { view: ExecutionView }) {
  return (
    <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-3.5">
      <DataBox title="Its input" text={view.input.text} cut={view.input.cut} empty="It started with no input." />
      <DataBox
        title="Its output"
        text={view.output.text}
        cut={view.output.cut}
        empty={view.execution.status === "SUCCEEDED" ? "It ended with no output." : "No output: it didn't succeed."}
      />
    </div>
  );
}

function CommandsView({ view }: { view: ExecutionView }) {
  return (
    <div class="tw:flex tw:flex-col tw:gap-3.5">
      {view.commands.map((command) => (
        <div key={command.label}>
          <h4 class={GROUP}>{command.label}</h4>
          <p class="tw:mt-0 tw:mb-1.5 tw:text-[.82rem] tw:text-muted">{command.about}</p>
          <Command text={command.command} />
        </div>
      ))}
      <p class={QUIET}>None of these is run from here: copy one into a terminal with the permission it needs.</p>
    </div>
  );
}

function Body(props: { view: ExecutionView; graph: FlowLayout; picks: Picks; asked: number }) {
  const { view, graph, picks, asked } = props;
  if (picks.view === "graph") return <GraphView view={view} graph={graph} picks={picks} asked={asked} />;
  if (picks.view === "data") return <InputOutputView view={view} />;
  if (picks.view === "commands") return <CommandsView view={view} />;
  return <StepsView view={view} picks={picks} />;
}

function verdictLinks(view: ExecutionView, days: number): { label: string; href: string; isPrimary: boolean }[] {
  const failed = view.marks.failed_step;
  if (failed?.function && failed.request_id) {
    return [
      { label: "Open the Lambda run", href: lambdaRunRoute(failed.function, failed.request_id), isPrimary: true },
    ];
  }
  const step = failed ? view.steps.findLast((each) => each.name === failed.state) : undefined;
  const started = step?.calls.map((callee) => startedExecutionRoute(callee, days)).find(Boolean);
  return started ? [{ label: "Open the execution it started", href: started, isPrimary: true }] : [];
}

/** The execution picked in the list, read whole. */
export function ExecutionInspector(props: {
  machine: string;
  address: string;
  graph: FlowLayout;
  before: PageExecution | undefined;
  after: PageExecution | undefined;
  picks: Picks;
  fixPlace: FixPlace;
}) {
  const { address, graph, before, after, picks, fixPlace } = props;
  const read = useRead<ExecutionView>(address);
  const view = read.data;
  const [replays, setReplays] = useState({ arn: "", count: 0 });
  const replayIt = (arn: string) => {
    setReplays({ arn, count: replays.count + 1 });
    picks.set({ view: "graph" });
  };
  const looking: Picks = {
    ...picks,
    set: (change) => {
      setReplays({ arn: "", count: replays.count });
      picks.set(change);
    },
  };
  return (
    <section class={`${PANEL} aa-sfn-inspector tw:flex tw:flex-col tw:gap-3.5`} aria-label="The execution picked">
      {read.error ? <p class={`${STATUS} aa-bad`}>{`Couldn't read it: ${read.error}`}</p> : null}
      {!view && read.reading ? (
        <p class={QUIET}>
          <Icon of={Workflow} size={14} />
          {" Reading its history…"}
        </p>
      ) : null}
      {view ? (
        <div
          key={view.execution.arn}
          class="tw:flex tw:flex-col tw:gap-3.5 tw:motion-safe:[animation:aa-rise_.35s_both]"
        >
          <Head view={view} before={before} after={after} picks={picks} />
          <Facts view={view} />
          <VerdictPanel verdict={view.verdict} links={verdictLinks(view, picks.days)} />
          {view.partial ? (
            <p class={`${B_NOTE} aa-b-warn`}>
              {`Its history was read up to ${view.events.toLocaleString("en-US")} events, so later steps may be missing.`}
            </p>
          ) : null}
          <ViewBar view={view} picks={looking} onReplay={() => replayIt(view.execution.arn)} />
          <Body
            view={view}
            graph={graph}
            picks={looking}
            asked={replays.arn === view.execution.arn ? replays.count : 0}
          />
          {view.findings.length ? <Fixes findings={view.findings} passing={[]} empty="" {...fixPlace} /> : null}
        </div>
      ) : null}
    </section>
  );
}

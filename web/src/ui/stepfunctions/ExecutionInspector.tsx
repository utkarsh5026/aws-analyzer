/**
 * One execution inspected, beside the Executions tab's list (GET /api/stepfunctions/execution?machine=&ref=,
 * server/sfn_executions.py): its status and name with ‹ › to the executions beside it in the list, a verdict that
 * says where it failed and why (or where it is now, or how it went), its numbers in one line, then five views:
 * Steps (its waterfall, a row per state, and the step picked: its tries, error, input and output, and for a failed
 * Lambda step that run's log), Graph (the path it took through the flow, which Replay plays, a state opening its step), Input & output
 * (the execution's own), Compare (it beside the last that succeeded, or another: CompareView) and Commands (redrive it, start it again, read its history: to copy, never run here).
 * "Start again" opens the Start tab with its input.
 * "Own tab" opens the same execution in a tab of its own, everything on one wide page (ExecutionPage).
 */

import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Footprints,
  Play,
  Repeat,
  RotateCcw,
  ScrollText,
  Timer,
  Workflow,
} from "lucide-preact";
import { useState } from "preact/hooks";
import type { ExecutionView, FlowLayout, PageExecution } from "../../api/stepfunctions";
import { CopyButton } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import type { DayWindow } from "../../lib/dayWindow";
import { COMPARE_VIEW, canTellEnd, executionPage, logsOf } from "../../lib/executionPage";
import { EXECUTION_VIEWS, noOutputWords, pickedStep, stepNamed, tookSeconds } from "../../lib/executions";
import { STEPFUNCTIONS_READS } from "../../lib/freshness";
import { executionRoute, secondsWords } from "../../lib/machinePage";
import { verdictSays } from "../../lib/onScreen";
import { startPage } from "../../lib/startExecution";
import { openInNewTab } from "../../state";
import { useSays } from "../agent/onScreen";
import { PANEL } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, QUIET, SEG, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { Fixes, VerdictPanel } from "../overview/Parts";
import { readAfresh, useRead } from "../useRead";
import { CompareView } from "./CompareView";
import { InputOutput, PartHead, RunningMark, StatusPill } from "./ExecutionParts";
import { ReplayGraph } from "./ReplayGraph";
import { CommandsView, StepCard, verdictLinks } from "./StepCard";
import { useAgreement, useStillRunning } from "./useUpToDate";
import { WaterfallRows } from "./Waterfall";

const FACTS = [
  "aa-sfn-facts tw:flex tw:flex-wrap tw:gap-x-5 tw:gap-y-1.5 tw:m-0 tw:text-[.82rem] tw:text-muted",
  "tw:[&_b]:text-ink tw:[&_b]:font-semibold tw:[&_b]:[font-variant-numeric:tabular-nums]",
  "tw:[&>span]:inline-flex tw:[&>span]:items-center tw:[&>span]:gap-1.5",
].join(" ");
interface Picks {
  /** The page's days, which its links to other pages keep. */
  days: DayWindow;
  view: string;
  step: string;
  /** What the Compare view puts beside it, '' for the last that succeeded. */
  other: string;
  set: (change: { view?: string; step?: string; execution?: string; other?: string }) => void;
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
  const ownPage = executionPage(view.machine, execution, picks.step, picks.days);
  return (
    <div class="aa-sfn-ins-head tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap">
      <StatusPill status={execution.status} />
      <h3 class="tw:m-0 tw:font-mono tw:text-[1.02rem] tw:font-semibold tw:min-w-0 tw:break-all">{execution.name}</h3>
      <span class="tw:ml-auto tw:inline-flex tw:gap-1">
        {canTellEnd(execution) ? (
          <KeepMePosted
            thing={{ kind: "execution", parts: [execution.arn] }}
            onEnded={() => readAfresh(STEPFUNCTIONS_READS)}
          />
        ) : null}
        <a
          class={`${GHOST} aa-sfn-logs`}
          href={logsOf(ownPage)}
          title="Every step's log lines on one clock, side by side, live while it runs"
        >
          <Icon of={ScrollText} />
          {execution.status === "RUNNING" ? "Watch live" : "Logs"}
        </a>
        <a
          class={`${GHOST} aa-sfn-own-tab`}
          href={ownPage}
          title="Open this execution in a tab of its own, everything on one page (o)"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            openInNewTab(ownPage);
          }}
        >
          <Icon of={AppWindow} />
          Own tab
        </a>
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
        <a
          class={`${GHOST} aa-sfn-again`}
          href={startPage(view.machine, view.execution, picks.days)}
          title="Start a new execution with this one's input: you see and edit it first"
        >
          <Icon of={RotateCcw} size={12} />
          Start again
        </a>
        <CopyButton text={view.execution.arn} label="Copy ARN" />
        {view.console ? (
          <a class={GHOST} href={view.console} target="_blank" rel="noreferrer noopener">
            Console <Icon of={ExternalLink} size={12} />
          </a>
        ) : null}
      </span>
    </div>
  );
}

function StepsView({ view, picks }: { view: ExecutionView; picks: Picks }) {
  const step = pickedStep(view.steps, picks.step);
  if (!view.marks.steps.length && !view.steps.length) {
    return <p class={QUIET}>No step has started yet: its history holds only its start.</p>;
  }
  const pickByName = (name: string) => {
    const chosen = stepNamed(view.steps, name);
    if (chosen) picks.set({ step: String(chosen.index) });
  };
  return (
    <>
      <PartHead title="Where its time went">{`${secondsWords(view.marks.seconds)} · click a row for its step`}</PartHead>
      <WaterfallRows marks={view.marks} picked={step?.name ?? ""} onPick={pickByName} />
      <p class="tw:m-0 tw:mt-1 tw:text-[.74rem] tw:text-muted">
        green ran · red failed · amber a try that was retried · hatched waiting to retry · <RunningMark /> still running
      </p>
      {view.steps_left_out ? (
        <p class={QUIET}>{`The first ${view.steps.length} steps are listed; ${view.steps_left_out} more aren't.`}</p>
      ) : null}
      {step ? (
        <div class="tw:mt-3 tw:pt-3.5 tw:border-t tw:border-line">
          <StepCard view={view} step={step} days={picks.days} />
        </div>
      ) : null}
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
        onPick={(name, isFull) => {
          const found = view.steps.find((each) => each.name === name);
          const chosen = found ? String(found.index) : "";
          picks.set(isFull ? { step: chosen } : { view: "steps", step: chosen });
        }}
        detail={step ? <StepCard view={view} step={step} days={picks.days} /> : null}
      />
      <p class="tw:m-0 tw:text-[.8rem] tw:text-muted">Click a state for its step.</p>
    </>
  );
}

interface BodyProps {
  view: ExecutionView;
  graph: FlowLayout;
  picks: Picks;
  asked: number;
  fixPlace: FixPlace;
}

function Body({ view, graph, picks, asked, fixPlace }: BodyProps) {
  if (picks.view === COMPARE_VIEW) {
    return (
      <CompareView
        ask={{ machine: view.machine, execution: view.execution, other: picks.other, days: picks.days }}
        onOther={(other) => picks.set({ other })}
        onState={(name) => {
          const step = stepNamed(view.steps, name);
          picks.set({ view: "steps", step: step ? String(step.index) : "" });
        }}
        fixPlace={fixPlace}
      />
    );
  }
  if (picks.view === "graph") return <GraphView view={view} graph={graph} picks={picks} asked={asked} />;
  if (picks.view === "data") {
    return (
      <InputOutput
        of={view.execution.name}
        input={{ ...view.input, empty: "It started with no input." }}
        output={{ ...view.output, empty: noOutputWords(view.execution.status) }}
      />
    );
  }
  if (picks.view === "commands") return <CommandsView view={view} />;
  return <StepsView view={view} picks={picks} />;
}

/** The execution picked in the list, read whole. */
export function ExecutionInspector(props: {
  machine: string;
  address: string;
  /** The execution as the list has it. */
  listed: PageExecution;
  graph: FlowLayout;
  before: PageExecution | undefined;
  after: PageExecution | undefined;
  picks: Picks;
  fixPlace: FixPlace;
}) {
  const { address, listed, graph, before, after, picks, fixPlace } = props;
  const read = useRead<ExecutionView>(address);
  const view = read.data;
  useStillRunning(address, view);
  useAgreement(listed, view);
  const { name } = listed;
  const picked = { kind: "execution", part: { key: "execution", value: name, text: name } };
  useSays(view ? verdictSays(view.verdict, view.findings) : null, picked);
  const [replays, setReplays] = useState({ arn: "", count: 0 });
  const compareHref = view ? executionRoute(view.machine, view.execution.name, picks.days, { view: COMPARE_VIEW }) : "";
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
      {read.error ? <SmallTrouble class={STATUS}>{`Couldn't read it: ${read.error}`}</SmallTrouble> : null}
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
          {picks.view === COMPARE_VIEW ? null : (
            <VerdictPanel
              verdict={view.verdict}
              findings={view.findings}
              links={verdictLinks(view, picks.days, compareHref)}
            />
          )}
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
            fixPlace={fixPlace}
          />
          {view.findings.length && picks.view !== COMPARE_VIEW ? (
            <Fixes findings={view.findings} passing={[]} empty="" {...fixPlace} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

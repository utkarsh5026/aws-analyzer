/**
 * The Start tab of a state machine's page (server/sfn_start.py): start a new execution with an input of your own, or
 * the one an earlier execution had ("Start again" on an execution opens it here, its input filled in). Nothing starts
 * until the button is clicked, and the tab says it's for real. The execution started is then followed, read every few
 * seconds until it ends: how it went in one sentence, its steps as they run, and a link to its own page.
 */

import { CircleAlert, Play, Workflow } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError, api } from "../../api/client";
import type { ExecutionView, MachinePage, StartedExecution, StartSetup } from "../../api/stepfunctions";
import type { DayWindow } from "../../lib/dayWindow";
import { executionPage } from "../../lib/executionPage";
import { STEPFUNCTIONS_READS } from "../../lib/freshness";
import { byteWords, checkEvent, formatEvent } from "../../lib/invoke";
import { statusWords } from "../../lib/machinePage";
import {
  followAddress,
  hasEnded,
  inputInUse,
  nameProblem,
  openingInput,
  startAccessAddress,
  startAddress,
  startedVerdict,
  startSetupAddress,
} from "../../lib/startExecution";
import { useFollowedHere } from "../../notifications";
import { Icon } from "../Icon";
import { JobCheck, TryAnyway, useJobCheck } from "../JobCheck";
import { JsonEditor } from "../JsonEditor";
import { B_NOTE, CHIP, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SPIN, SR } from "../look";
import { Trouble } from "../nim/Said";
import { BUTTON, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { readAfresh, useRead } from "../useRead";
import { StatusPill } from "./ExecutionParts";
import { WaterfallRows } from "./Waterfall";

const FOLLOW_EVERY_MS = 3000;
const FOLLOW_FOR_MS = 10 * 60 * 1000;
const DOUBLE_CLICK_MS = 1000;
const NOT_FOUND = 404;

const COMPOSER = `${OV_PANEL} aa-sfn-start tw:grid tw:grid-cols-[minmax(0,1fr)_250px] tw:gap-4.5`;
const INPUTS = "aa-sfn-start-inputs tw:border-0 tw:p-0 tw:m-0 tw:mb-2.5 tw:flex tw:flex-wrap tw:gap-1.5";
const NAME = [
  "aa-sfn-start-name tw:w-full tw:box-border tw:py-1.5 tw:px-2 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-ink tw:[font:.82rem_var(--mono)] tw:focus:outline-none tw:focus:border-accent tw:[&.aa-bad]:border-bad",
].join(" ");
const WARNING = [
  "aa-sfn-start-warning tw:flex tw:gap-2 tw:items-start tw:m-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:text-[.8rem]",
  "tw:bg-warn-soft tw:text-ink tw:[&_svg]:text-warn tw:[&_svg]:flex-none tw:[&_svg]:mt-0.5",
].join(" ");
const GO = [
  `${BUTTON} aa-primary aa-sfn-start-go tw:justify-center tw:py-2`,
  "tw:disabled:opacity-50 tw:disabled:cursor-default",
].join(" ");

function wordsOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** Starts an execution, one at a time and never twice for a double click; the one started last. */
function useStart(machine: string) {
  const [started, setStarted] = useState<StartedExecution | null>(null);
  const [problem, setProblem] = useState("");
  const [isStarting, setStarting] = useState(false);
  const isBusy = useRef(false);
  const lastSent = useRef(0);

  const start = async (input: string, name: string) => {
    if (isBusy.current || Date.now() - lastSent.current < DOUBLE_CLICK_MS) return;
    isBusy.current = true;
    lastSent.current = Date.now();
    setStarting(true);
    setProblem("");
    setStarted(null);
    try {
      setStarted(await api<StartedExecution>(startAddress(machine), { input, name }));
      readAfresh(STEPFUNCTIONS_READS);
    } catch (failure) {
      setProblem(wordsOf(failure));
    } finally {
      isBusy.current = false;
      setStarting(false);
    }
  };
  return { started, problem, isStarting, start };
}

/** The execution just started, read every FOLLOW_EVERY_MS until it ends, or for FOLLOW_FOR_MS. */
function useFollowed(machine: string, started: StartedExecution, isKept: boolean) {
  const [view, setView] = useState<ExecutionView | null>(null);
  const [stopped, setStopped] = useState("");
  useEffect(() => {
    if (!isKept) return;
    let isGone = false;
    let timer = 0;
    const until = Date.now() + FOLLOW_FOR_MS;
    const look = async () => {
      let seen: ExecutionView | null = null;
      try {
        seen = await api<ExecutionView>(followAddress(machine, started));
      } catch (failure) {
        const isNotThereYet = failure instanceof ApiError && failure.status === NOT_FOUND;
        if (!isNotThereYet && !isGone) setStopped(`Couldn't follow it: ${wordsOf(failure)}`);
        if (!isNotThereYet) return;
      }
      if (isGone) return;
      if (seen) setView(seen);
      if (hasEnded(seen)) {
        readAfresh(STEPFUNCTIONS_READS);
        return;
      }
      if (Date.now() < until) timer = window.setTimeout(look, FOLLOW_EVERY_MS);
      else setStopped("Stopped following it after 10 minutes. It goes on: open it to see where it is.");
    };
    look();
    return () => {
      isGone = true;
      window.clearTimeout(timer);
    };
  }, [started.arn]);
  return { view, stopped };
}

function Followed({ setup, started, days }: { setup: StartSetup; started: StartedExecution; days: DayWindow }) {
  useFollowedHere(`execution|${started.arn}`);
  const { view, stopped } = useFollowed(setup.machine, started, setup.keeps_history);
  const [picked, setPicked] = useState("");
  const page = executionPage(setup.machine, started, "", days);
  const links = setup.keeps_history ? [{ label: "Open the execution", href: page, isPrimary: true }] : [];
  const isGoing = setup.keeps_history && !hasEnded(view) && !stopped;
  return (
    <>
      <VerdictPanel
        verdict={view && !started.was_running ? view.verdict : startedVerdict(started, setup)}
        links={links}
      />
      {setup.keeps_history ? (
        <section class={`${OV_PANEL} aa-sfn-started ${OV_ENTER}`} aria-label="The execution started">
          <div class={OV_PANEL_HEAD}>
            <h2 class="tw:flex tw:items-center tw:gap-2">
              <StatusPill
                status={view?.execution.status ?? "RUNNING"}
                words={view ? statusWords(view.execution.status) : "started"}
              />
              <code class="tw:[overflow-wrap:anywhere]">{started.name}</code>
            </h2>
            <span>{isGoing ? "read every 3 s until it ends" : ""}</span>
          </div>
          {view?.marks.steps.length ? (
            <WaterfallRows marks={view.marks} picked={picked} onPick={setPicked} />
          ) : (
            <p class={QUIET}>
              <Icon of={Workflow} size={14} />
              {setup.type === "EXPRESS"
                ? " Waiting for its log lines: they reach CloudWatch a few seconds after they're written."
                : " No step has started yet."}
            </p>
          )}
          {stopped ? <p class={`${B_NOTE} aa-b-warn`}>{stopped}</p> : null}
        </section>
      ) : null}
    </>
  );
}

function Composer({ setup, days }: { setup: StartSetup; days: DayWindow }) {
  const [input, setInput] = useState(() => openingInput(setup));
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const { started, problem, isStarting, start } = useStart(setup.machine);
  const inUse = inputInUse(setup, input, picked);
  const check = checkEvent(input, setup.max_input_bytes, "Step Functions");
  const badName = nameProblem(name, setup.max_name_chars);
  const checking = useJobCheck(startAccessAddress(setup.machine));
  const isReady = check.ok && !badName && !isStarting;
  const canStart = isReady && !checking.isBlocked && !checking.isChecking;
  const startIt = () => start(input, name.trim());
  const go = () => {
    if (canStart) startIt();
  };
  return (
    <>
      <section class={`${COMPOSER} ${OV_ENTER}`} aria-label="The execution to start">
        <div class="tw:min-w-0">
          <div class={OV_PANEL_HEAD}>
            <h2>Input</h2>
            <span>start from one, then edit it</span>
          </div>
          <fieldset class={INPUTS}>
            <legend class={SR}>Start from</legend>
            {setup.inputs.map((each) => (
              <button
                key={each.label}
                type="button"
                class={`${CHIP}${each.kind === "failed" ? " aa-kb-chip-bad" : ""}${each === inUse ? " aa-on" : ""}`}
                aria-pressed={each === inUse}
                onClick={() => {
                  setInput(each.input);
                  setPicked(each.label);
                }}
              >
                {each.label}
              </button>
            ))}
          </fieldset>
          <JsonEditor
            hook="aa-sfn-start-input"
            label="The input to start with, as JSON"
            value={input}
            isBad={!check.ok}
            onChange={setInput}
            onSubmit={go}
          />
          <p class="tw:flex tw:items-center tw:gap-2 tw:mt-1.5 tw:mb-0 tw:text-[.8rem] tw:text-muted">
            {check.ok ? (
              <span>{`JSON · ${byteWords(check.bytes)}${input.trim() ? "" : " (sends {})"}`}</span>
            ) : (
              <span class="tw:text-bad">{check.problem}</span>
            )}
            <button type="button" class={`${GHOST} tw:ml-auto`} onClick={() => setInput(formatEvent(input))}>
              Tidy
            </button>
            <span class="tw:text-[.74rem]">Ctrl Enter starts it</span>
          </p>
        </div>
        <div class="tw:flex tw:flex-col tw:gap-3 tw:text-[.84rem]">
          <label class="tw:flex tw:flex-col tw:gap-1">
            <span class="tw:text-muted tw:text-[.78rem]">Name (optional)</span>
            <input
              type="text"
              class={`${NAME}${badName ? " aa-bad" : ""}`}
              value={name}
              placeholder="picked for you"
              spellcheck={false}
              onInput={(event) => setName(event.currentTarget.value)}
            />
            {badName ? <span class="tw:text-bad tw:text-[.78rem]">{badName}</span> : null}
          </label>
          <p class={WARNING}>
            <Icon of={CircleAlert} size={14} />
            <span>
              This starts it for real, from its first state: whatever its states write, send or call happens again, and
              it's billed.
            </span>
          </p>
          <button type="button" class={GO} disabled={!canStart} onClick={go}>
            {isStarting ? <span class={SPIN} aria-hidden="true" /> : <Icon of={Play} size={14} />}
            {isStarting ? "Starting…" : "Start execution"}
          </button>
          {checking.isBlocked && isReady ? <TryAnyway onClick={startIt} /> : null}
          <p class="tw:m-0 tw:text-muted tw:text-[.76rem]">
            {`Runs ${setup.machine} in ${setup.region} as it's defined now, which may have changed since an earlier execution.`}
          </p>
        </div>
      </section>
      {isStarting || (started && !checking.isBlocked) ? null : <JobCheck checking={checking} verb="Execution" />}
      {problem ? <p class={`${B_NOTE} aa-b-warn`} role="alert">{`Not started: ${problem}`}</p> : null}
      {started ? <Followed key={started.arn} setup={setup} started={started} days={days} /> : null}
    </>
  );
}

/** The Start tab of the state machine `page` is about; its address says which execution to start again, if any. */
export function StartTab({ page, args }: { page: MachinePage; args: Record<string, string> }) {
  const address = startSetupAddress(page.machine.name, args);
  const read = useRead<StartSetup>(address);
  return (
    <>
      {read.error ? <Trouble>{`Couldn't read what it can start from: ${read.error}`}</Trouble> : null}
      {!read.data && read.reading ? (
        <Waiting service="stepfunctions">Reading the inputs of its latest executions…</Waiting>
      ) : null}
      {read.data?.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
      {read.data ? <Composer key={address} setup={read.data} days={page} /> : null}
    </>
  );
}

/**
 * SageMaker's Pipelines tab: which pipeline is failing and at which step, a card per pipeline with a square per run,
 * and the run picked drawn step by step (RunGraph.tsx) beside the step picked, when each step ran, and the command
 * that retries from the step that failed. The pipeline, run and step are in the address.
 */

import type { ComponentChildren } from "preact";
import { Fragment } from "preact";
import type { PipelineLine, PipelinesPage, RunMark, RunPage, RunStory, StepBox } from "../../api/sagemaker";
import { changedAgo } from "../../lib/ago";
import { PIPELINES_TAB, pickedStep, sagemakerAddress, sagemakerPage, trainingJobPage } from "../../lib/sagemakerPage";
import { spanWords } from "../../lib/thisMachine";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { OV_ENTER, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { readAfresh, useRead } from "../useRead";
import { Boxed, Facts, NAME, Notes, NUMBER, Panel, SMALL, STACK, TWO } from "./parts";
import { RunGraph } from "./RunGraph";

const PERCENT = 100;
const THINNEST = 1.2;
const CARD = [
  "aa-sm-pipeline tw:block tw:py-3 tw:px-4 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:text-left",
  "tw:text-ink tw:[font:inherit] tw:cursor-pointer tw:hover:border-line-2 tw:[&.aa-on]:border-accent",
  "tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const SQUARES: Record<string, string> = {
  bad: "tw:bg-bad",
  ok: "tw:bg-ok",
  live: "tw:bg-accent",
  warn: "tw:bg-warn",
};

interface Place {
  pipeline: string;
  run: string;
  step: string;
}

function open(place: Partial<Place>) {
  location.replace(sagemakerPage(PIPELINES_TAB, place as Record<string, string>));
}

function squareOf(run: RunMark): string {
  return SQUARES[run.tone] ?? "tw:bg-line-2";
}

function PipelineCard({ line, isOn }: { line: PipelineLine; isOn: boolean }) {
  const oldestFirst = [...line.runs].reverse();
  const when = line.last_run ? `${line.status.toLowerCase()} · started ${changedAgo(line.last_run)}` : "never ran";
  return (
    <button
      type="button"
      class={`${CARD}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={() => open({ pipeline: line.name })}
    >
      <span class="tw:flex tw:items-center tw:justify-between tw:gap-3">
        <b class={NAME}>{line.name}</b>
        <span class="tw:flex tw:gap-1" aria-hidden="true">
          {oldestFirst.map((run) => (
            <i key={run.arn} class={`tw:w-3 tw:h-3 tw:rounded-[3px] ${squareOf(run)}`} title={run.status} />
          ))}
        </span>
      </span>
      <small class={SMALL}>{when}</small>
    </button>
  );
}

function RunSwitch({ page, pipeline }: { page: RunPage; pipeline: string }) {
  if (page.runs.length < 2) return <>its only run</>;
  return (
    <span class="tw:flex tw:flex-wrap tw:gap-1.5">
      {page.runs.map((run) => {
        const isOn = run.arn === page.run.arn;
        return (
          <button
            key={run.arn}
            type="button"
            aria-pressed={isOn}
            title={`${run.status}, started ${changedAgo(run.started)}`}
            onClick={() => open({ pipeline, run: run.arn })}
            class={`tw:inline-flex tw:items-center tw:gap-1.5 tw:py-0.5 tw:px-2 tw:rounded-md tw:border tw:bg-transparent tw:text-[.78rem] tw:[font-family:inherit] tw:text-ink tw:cursor-pointer ${isOn ? "tw:border-accent tw:bg-accent-soft" : "tw:border-line"}`}
          >
            <i class={`tw:w-2.5 tw:h-2.5 tw:rounded-[3px] ${squareOf(run)}`} />
            {run.name}
          </button>
        );
      })}
    </span>
  );
}

function jobOf(step: StepBox): ComponentChildren {
  if (!step.job) return "";
  return step.job_kind === "training job" ? <a href={trainingJobPage(step.job)}>{step.job}</a> : step.job;
}

function tookOf(step: StepBox): string {
  if (step.is_cached) return "reused an earlier result";
  return step.seconds === null ? "—" : spanWords(step.seconds);
}

function StepPanel({ step }: { step: StepBox }) {
  return (
    <Panel title={step.name} note={<Pill label={step.status} tone={step.tone} />} step={3}>
      {step.reason ? (
        <Boxed tone="bad">
          <p class="tw:font-mono tw:text-[.8rem] tw:[overflow-wrap:anywhere]">{step.reason}</p>
          {step.job_kind === "training job" ? (
            <p>
              <a href={trainingJobPage(step.job)}>See its log and what to change</a>
            </p>
          ) : null}
        </Boxed>
      ) : null}
      <Facts
        rows={[
          ["Type", step.type],
          ["Took", tookOf(step)],
          ["Tries", step.attempts > 1 ? String(step.attempts) : ""],
          ["Runs when", step.branch ? `the condition says ${step.branch}` : ""],
          ["Job", jobOf(step)],
        ]}
      />
      {step.look.startsWith("aws ") ? (
        <>
          <p class={`${QUIET} tw:mt-3! tw:mb-1.5!`}>Its log, in a terminal:</p>
          <Command text={step.look} />
        </>
      ) : null}
    </Panel>
  );
}

function Waterfall({ run }: { run: RunStory }) {
  const ran = run.steps.filter((step) => step.start !== null);
  if (!ran.length) return null;
  return (
    <Panel title="When each step ran" note={run.seconds === null ? "" : `${spanWords(run.seconds)} in all`} step={4}>
      <div class="tw:grid tw:grid-cols-[minmax(80px,auto)_minmax(0,1fr)_auto] tw:gap-x-2.5 tw:gap-y-2 tw:items-center tw:text-[.83rem]">
        {ran.map((step) => {
          const width = Math.max(THINNEST, (step.width ?? 0) * PERCENT);
          return (
            <Fragment key={step.name}>
              <span>{step.name}</span>
              <span class="tw:relative tw:h-2.5 tw:rounded tw:bg-paper-2">
                <i
                  class={`tw:absolute tw:inset-y-0 tw:rounded ${SQUARES[step.tone] ?? "tw:bg-muted"}`}
                  style={{ left: `min(${(step.start ?? 0) * PERCENT}%, ${PERCENT - width}%)`, width: `${width}%` }}
                />
              </span>
              <span class={NUMBER}>{step.is_cached ? "reused" : tookOf(step)}</span>
            </Fragment>
          );
        })}
      </div>
    </Panel>
  );
}

function Run({ page, args }: { page: RunPage; args: Record<string, string> }) {
  const { run, pipeline } = page;
  const step = pickedStep(run.steps, args.step);
  const pickStep = (name: string) => open({ pipeline, run: args.run ?? "", step: name });
  return (
    <>
      <Notes notes={page.notes} />
      <div class={TWO}>
        <Panel title={`How ${run.name} went`} note={<RunSwitch page={page} pipeline={pipeline} />}>
          {run.tone === "live" ? (
            <p class="tw:mt-0 tw:mb-2.5">
              <KeepMePosted
                thing={{ kind: "pipeline_run", parts: [pipeline, run.arn] }}
                isOpened={args.pipeline === pipeline}
                onEnded={() => readAfresh("api/sagemaker_env/")}
              />
            </p>
          ) : null}
          {run.summary ? <p class={`${QUIET} tw:mt-0! tw:mb-2!`}>{run.summary}</p> : null}
          <RunGraph run={run} picked={step?.name ?? ""} onPick={pickStep} />
        </Panel>
        <div class={STACK}>
          {step ? <StepPanel step={step} /> : null}
          <Waterfall run={run} />
          {run.retry ? (
            <Panel title="Once it's fixed" note="from the failed step, not from the start" step={5}>
              <Command text={run.retry} />
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

function RunOf({ line, args }: { line: PipelineLine; args: Record<string, string> }) {
  const address = line.runs.length ? sagemakerAddress("run", { pipeline: line.name, run: args.run ?? "" }) : null;
  const read = useRead<RunPage>(address);
  if (!address) return <p class={QUIET}>{`${line.name} has never run.`}</p>;
  if (read.error) return <Trouble>{`Couldn't read the run: ${read.error}`}</Trouble>;
  if (!read.data) return <Waiting service="sagemaker_env">Reading the run and its steps…</Waiting>;
  return <Run page={read.data} args={args} />;
}

export function Pipelines({ page, args }: { page: PipelinesPage; args: Record<string, string> }) {
  const shown = page.pipelines.find((line) => line.name === args.pipeline) ?? page.pipelines[0];
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      <Notes notes={page.notes} />
      {shown ? (
        <>
          <div
            class={`tw:grid tw:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] tw:gap-3 ${OV_ENTER}`}
            style={{ "--aa-step": 1 }}
          >
            {page.pipelines.map((line) => (
              <PipelineCard key={line.name} line={line} isOn={line.name === shown.name} />
            ))}
          </div>
          <RunOf key={shown.name} line={shown} args={shown.name === args.pipeline ? args : {}} />
        </>
      ) : null}
    </>
  );
}

/**
 * One step of an execution, whole: its status and times, its error, its tries, what it called, the Lambda run behind it
 * when it failed, and under it all its input or output. Also what the inspector and the execution's page both show of an
 * execution: where its verdict's button goes, and its commands to copy.
 */

import { ExternalLink, Play } from "lucide-preact";
import type { ExecutionView, StepDetail } from "../../api/stepfunctions";
import { lambdaRunRoute } from "../../lib/apiTabs";
import { startedExecutionRoute } from "../../lib/callees";
import type { DayWindow } from "../../lib/dayWindow";
import { isUnsuccessful, retriesOf, toneOf } from "../../lib/executions";
import { invokeAgainPage } from "../../lib/invokeAgain";
import { secondsWords } from "../../lib/machinePage";
import { pageRoute } from "../../lib/route";
import { Command } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { RunLog } from "../lambda/RunLog";
import { GHOST, QUIET } from "../look";
import { GROUP, type VerdictLink } from "../overview/Parts";
import { CalleeName } from "./CalleeName";
import { InputOutput, PartHead, StatusPill } from "./ExecutionParts";

const TRY = [
  "aa-sfn-try tw:flex tw:items-start tw:gap-2.5 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:text-[.8rem]",
  "tw:[&+&]:mt-1 tw:bg-paper tw:[&.aa-t-bad]:bg-bad-soft",
].join(" ");
const WHY = [
  "aa-sfn-why tw:m-0 tw:py-2 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:text-bad tw:text-[.82rem]",
  "tw:font-mono tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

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
  const again = invokeAgainPage(view, step);
  return (
    <div>
      <PartHead title={`${step.function}'s run`}>
        {again ? (
          <a
            class={`${GHOST} aa-sfn-invoke-again tw:mr-1.5 tw:text-ink!`}
            href={again}
            title={`Opens ${step.function}'s Invoke tab with the event this step sent: you see and edit it first`}
          >
            <Icon of={Play} size={12} />
            Run it again with this event
          </a>
        ) : null}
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

function WhatItCalled({ step, days }: { step: StepDetail; days: DayWindow }) {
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

/** The step whole: what happened, then its data, each as wide as the box. */
export function StepCard({ view, step, days }: { view: ExecutionView; step: StepDetail; days: DayWindow }) {
  const retries = retriesOf(step);
  return (
    <section class="aa-sfn-step tw:flex tw:flex-col tw:gap-3.5" aria-label={`The step ${step.name}`}>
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
      <InputOutput
        of={step.name}
        input={{ text: step.input, cut: step.cut, empty: "The history kept no input for it." }}
        output={{
          text: step.output,
          cut: step.cut,
          empty: step.status === "running" ? "Still running." : "No output: it didn't finish with one.",
        }}
      />
    </section>
  );
}

/** The commands about an execution, each whole with Copy: none is run here. */
export function CommandsView({ view }: { view: ExecutionView }) {
  return (
    <div class="tw:flex tw:flex-col tw:gap-3.5">
      {view.commands.map((command) => (
        <div key={command.label}>
          <h4 class={GROUP}>{command.label}</h4>
          <p class="tw:mt-0 tw:mb-1.5 tw:text-[.82rem] tw:text-muted">{command.about}</p>
          <Command text={command.command} />
        </div>
      ))}
      <p class={QUIET}>
        None of these is run from here: copy one into a terminal with the permission it needs. Start again, above,
        starts a new one from the page.
      </p>
    </div>
  );
}

/**
 * The verdict's buttons: the Lambda run that broke it, else the execution its failed step started, then, for one that
 * didn't succeed, it beside one that did (`compareHref`).
 */
export function verdictLinks(view: ExecutionView, days: DayWindow, compareHref: string): VerdictLink[] {
  const causes = causeLinks(view, days);
  if (!isUnsuccessful(view.execution.status)) return causes;
  return [...causes, { label: "Compare with one that worked", href: compareHref, isPrimary: !causes.length }];
}

function causeLinks(view: ExecutionView, days: DayWindow): VerdictLink[] {
  const failed = view.marks.failed_step;
  const step = failed ? view.steps.findLast((each) => each.name === failed.state) : undefined;
  const again = step ? invokeAgainPage(view, step) : "";
  if (failed?.function && failed.request_id) {
    const links = [
      { label: "Open the Lambda run", href: lambdaRunRoute(failed.function, failed.request_id), isPrimary: true },
    ];
    return again ? [...links, { label: `Run ${failed.function} again`, href: again, isPrimary: false }] : links;
  }
  const started = step?.calls.map((callee) => startedExecutionRoute(callee, days)).find(Boolean);
  return started ? [{ label: "Open the execution it started", href: started, isPrimary: true }] : [];
}

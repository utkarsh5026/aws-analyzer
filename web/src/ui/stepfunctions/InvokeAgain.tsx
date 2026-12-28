/**
 * The way from a step to running its Lambda function again: a link to the function's Invoke tab with the event the
 * step sent filled in, or a line saying why it can't be offered. The link runs nothing: Invoke, on that tab, does.
 */

import { Play } from "lucide-preact";
import type { ExecutionView, StepDetail } from "../../api/stepfunctions";
import { invokeAgainPage } from "../../lib/invokeAgain";
import { Icon } from "../Icon";
import { GHOST, QUIET } from "../look";

export function InvokeAgain({ view, step }: { view: ExecutionView; step: StepDetail }) {
  const page = invokeAgainPage(view, step);
  if (!page) return null;
  return (
    <a
      class={`${GHOST} aa-sfn-invoke-again tw:mr-1.5 tw:text-ink!`}
      href={page}
      title={`Opens ${step.function}'s Invoke tab with the event this step sent: you see and edit it first`}
    >
      <Icon of={Play} size={12} />
      Run it again with this event
    </a>
  );
}

export function WhyNotAgain({ step }: { step: StepDetail }) {
  if (!step.again?.problem) return null;
  return <p class={`${QUIET} aa-sfn-not-again tw:mt-0 tw:mb-1.5`}>{step.again.problem}</p>;
}

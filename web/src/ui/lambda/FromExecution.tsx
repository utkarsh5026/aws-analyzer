/**
 * What the Invoke tab adds when it was opened from a step of a Step Functions execution: whose event the editor holds,
 * and, once the function has been called, how it went then and now, with the redrive when that's what's next.
 */

import { ArrowRight, CircleCheck, CircleX, RotateCcw, Workflow } from "lucide-preact";
import type { InvokePage } from "../../api/invoke";
import {
  type AskedStep,
  askedStepPage,
  type Outcome,
  outcomeNow,
  outcomeThen,
  readThenNow,
} from "../../lib/invokeAgain";
import { Command } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";

const ORIGIN = [
  "aa-iv-origin tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap tw:text-[.86rem]",
  "tw:py-2.5 tw:border-y tw:border-line",
].join(" ");
const SIDE = "aa-iv-side-of tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0 tw:flex-1";

/** The line over the editor: which step sent this event and how it went, the way back, and the event put back. */
export function Origin({ asked, wasEdited, onReset }: { asked: AskedStep; wasEdited: boolean; onReset: () => void }) {
  const { view, step } = asked;
  const isFailed = step.status === "failed";
  return (
    <section class={`${ORIGIN} ${OV_ENTER}`} aria-label="Where this event is from">
      <Icon of={Workflow} size={16} />
      <span class="tw:min-w-0">
        {"The event "}
        <b class="tw:font-mono tw:text-[.82rem]">{step.name}</b>
        {" sent in "}
        <a href={askedStepPage(asked)}>{view.execution.name}</a>
        {isFailed ? " · it failed then" : " · it worked then"}
        {step.error ? <code class="tw:text-bad tw:ml-1.5">{step.error}</code> : null}
      </span>
      <span class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-2">
        {wasEdited ? (
          <>
            <span class="tw:text-muted tw:text-[.8rem]">edited</span>
            <button type="button" class={GHOST} onClick={onReset}>
              <Icon of={RotateCcw} size={12} />
              Put it back
            </button>
          </>
        ) : null}
        <a class={GHOST} href={askedStepPage(asked)}>
          Back to the execution
        </a>
      </span>
    </section>
  );
}

function OutcomeSide({ outcome }: { outcome: Outcome }) {
  return (
    <div class={SIDE}>
      <span class="tw:text-muted tw:text-[.78rem]">{outcome.title}</span>
      <span
        class={`tw:flex tw:items-center tw:gap-1.5 tw:font-semibold ${outcome.isOk ? "tw:text-ok" : "tw:text-bad"}`}
      >
        <Icon of={outcome.isOk ? CircleCheck : CircleX} size={16} />
        {outcome.words}
      </span>
      <span class="tw:text-[.8rem] tw:text-muted">
        {outcome.error ? <code class="tw:text-ink tw:mr-2">{outcome.error}</code> : null}
        {outcome.took ? `took ${outcome.took}` : ""}
      </span>
    </div>
  );
}

/** How the step went in the execution beside how the call just made went, and what that says to do. */
export function ThenNow({ asked, page, wasEdited }: { asked: AskedStep; page: InvokePage; wasEdited: boolean }) {
  const reading = readThenNow(asked, page, wasEdited);
  return (
    <section class={`${OV_PANEL} aa-iv-then-now ${OV_ENTER}`} aria-label="Then and now">
      <div class={OV_PANEL_HEAD}>
        <h2>{reading.headline}</h2>
      </div>
      <div class="tw:flex tw:items-center tw:gap-5 tw:my-2">
        <OutcomeSide outcome={outcomeThen(asked)} />
        <span class="tw:text-muted">
          <Icon of={ArrowRight} size={18} />
        </span>
        <OutcomeSide outcome={outcomeNow(page, wasEdited)} />
      </div>
      {reading.detail ? <p class="tw:m-0 tw:text-[.84rem]">{reading.detail}</p> : null}
      {reading.redrive ? (
        <div class="tw:mt-2">
          <Command text={reading.redrive.command} />
        </div>
      ) : null}
    </section>
  );
}

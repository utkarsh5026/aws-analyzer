/**
 * What the Invoke tab adds when it was opened from a step of a Step Functions execution: whose event the editor holds,
 * and, once the function has been called, how it went then and now, with how to carry the execution on.
 */

import { ArrowRight, CircleCheck, CircleDashed, CircleX, RotateCcw, Workflow } from "lucide-preact";
import type { InvokePage } from "../../api/invoke";
import type { StepEvent } from "../../api/stepfunctions";
import { type Outcome, outcomeNow, outcomeThen, readThenNow, stepPage } from "../../lib/invokeAgain";
import { Command } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";

const ORIGIN = [
  "aa-iv-origin tw:flex tw:items-center tw:gap-2.5 tw:flex-wrap tw:text-[.86rem]",
  "tw:py-2.5 tw:border-y tw:border-line",
].join(" ");
const SIDE = "aa-iv-outcome tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0 tw:flex-1";
const HOW_IT_WENT: Record<string, string> = {
  ok: " · it worked then",
  failed: " · it failed then",
  running: " · it hadn't finished",
  sent: " · it didn't wait for the answer",
};
const TONES = {
  ok: { color: "tw:text-ok", icon: CircleCheck },
  bad: { color: "tw:text-bad", icon: CircleX },
  "": { color: "tw:text-muted", icon: CircleDashed },
};

interface OriginProps {
  from: StepEvent;
  notes: string[];
  wasEdited: boolean;
  onReset: () => void;
}

/** The line over the editor: which step sent this event and how it went, the way back, and the event put back. */
export function Origin({ from, notes, wasEdited, onReset }: OriginProps) {
  return (
    <section class={`${ORIGIN} ${OV_ENTER}`} aria-label="Where this event is from">
      <Icon of={Workflow} size={16} />
      <span class="tw:min-w-0">
        {"The event "}
        <b class="tw:font-mono tw:text-[.82rem]">{from.state}</b>
        {" sent in "}
        <a href={stepPage(from)}>{from.execution}</a>
        {HOW_IT_WENT[from.outcome] ?? ""}
        {from.error ? <code class="tw:text-bad tw:ml-1.5">{from.error}</code> : null}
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
        <a class={GHOST} href={stepPage(from)}>
          Back to the execution
        </a>
      </span>
      {notes.filter(Boolean).map((note) => (
        <p key={note} class={`${QUIET} tw:m-0 tw:basis-full`}>
          {note}
        </p>
      ))}
    </section>
  );
}

function OutcomeSide({ outcome }: { outcome: Outcome }) {
  const { color, icon } = TONES[outcome.tone];
  return (
    <div class={SIDE}>
      <span class="tw:text-muted tw:text-[.78rem]">{outcome.title}</span>
      <span class={`tw:flex tw:items-center tw:gap-1.5 tw:font-semibold ${color}`}>
        <Icon of={icon} size={16} />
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
export function ThenNow({ from, page, wasEdited }: { from: StepEvent; page: InvokePage; wasEdited: boolean }) {
  const said = readThenNow(from, page, wasEdited);
  return (
    <section class={`${OV_PANEL} aa-iv-then-now ${OV_ENTER}`} aria-label="Then and now">
      <div class={OV_PANEL_HEAD}>
        <h2>{said.headline}</h2>
      </div>
      <div class="tw:flex tw:items-center tw:gap-5 tw:my-2">
        <OutcomeSide outcome={outcomeThen(from)} />
        <span class="tw:text-muted">
          <Icon of={ArrowRight} size={18} />
        </span>
        <OutcomeSide outcome={outcomeNow(page, wasEdited)} />
      </div>
      {said.detail ? <p class="tw:m-0 tw:text-[.84rem]">{said.detail}</p> : null}
      {said.redrive ? (
        <div class="tw:mt-2">
          <Command text={said.redrive} />
        </div>
      ) : null}
      {said.startAgain ? (
        <a class={`${GHOST} aa-iv-start-again tw:inline-block tw:mt-2`} href={said.startAgain}>
          <Icon of={RotateCcw} size={12} />
          {`Start ${from.execution} again`}
        </a>
      ) : null}
    </section>
  );
}

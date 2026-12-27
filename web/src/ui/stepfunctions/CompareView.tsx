/**
 * One execution beside another (GET /api/stepfunctions/compare?machine=&ref=, server/sfn_compare.py): by default the
 * last that succeeded before it, or the one picked. What sets it apart in one sentence, then each state with how long
 * it took in both, the input fields that differ and what that says to do. It's the Compare view of the Executions
 * tab's inspector and the Compare tab of an execution's own page; the one beside it is in the address (other=).
 */

import { useState } from "preact/hooks";
import type { ComparedStep, ExecutionComparison, InputDifference, PageExecution } from "../../api/stepfunctions";
import { DEFAULT_DAYS } from "../../lib/apiPage";
import {
  barWidth,
  type CompareAsk,
  compareAddress,
  differenceTone,
  INPUT_WORDS,
  longestOf,
  opensOnDifferences,
  optionWords,
  pickable,
  referenceOf,
  runsWords,
} from "../../lib/compareExecutions";
import type { DayWindow } from "../../lib/dayWindow";
import { executionPage } from "../../lib/executionPage";
import { B_NOTE, GHOST, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Fixes, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import type { FixPlace } from "./ExecutionInspector";
import { PartHead, SFN_PICK, SFN_TABLE, STATE_NAME, StatusPill } from "./ExecutionParts";

const USUAL_DAYS: DayWindow = { days: DEFAULT_DAYS };
const INDENT_PX = 14;
const DIFFERENCE = [
  "tw:[&.aa-t-bad]:text-bad tw:[&.aa-t-bad]:font-medium tw:[&.aa-t-warn]:text-warn tw:[&.aa-t-idle]:text-muted",
  "tw:[overflow-wrap:anywhere]",
].join(" ");
const BAR = "tw:block tw:h-1 tw:mt-1 tw:rounded-full tw:origin-left tw:motion-safe:[animation:aa-grow-right_.5s_both]";

function OtherPicker(props: { found: ExecutionComparison; other: string; onOther: (other: string) => void }) {
  const { found, other, onOther } = props;
  const chosen = found.other && other ? referenceOf(found.other) : "";
  return (
    <label class="aa-sfn-beside tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-[.84rem] tw:text-muted">
      Beside
      <select class={SFN_PICK} value={chosen} onChange={(event) => onOther(event.currentTarget.value)}>
        <option value="">
          {found.other && !other
            ? `the last that succeeded: ${optionWords(found.other)}`
            : "the last that succeeded before it"}
        </option>
        {pickable(found.others, other ? found.other : null).map((execution) => (
          <option key={execution.arn} value={referenceOf(execution)}>
            {optionWords(execution)}
          </option>
        ))}
      </select>
    </label>
  );
}

function ColumnHead({ execution, machine, days }: { execution: PageExecution; machine: string; days: DayWindow }) {
  return (
    <span class="tw:inline-flex tw:items-center tw:gap-2 tw:flex-wrap">
      <a class="tw:font-mono tw:text-[.8rem] tw:break-all" href={executionPage(machine, execution, "", days)}>
        {execution.name}
      </a>
      <StatusPill status={execution.status} />
    </span>
  );
}

function Took({ step, side, longest }: { step: ComparedStep; side: "this" | "other"; longest: number }) {
  const runs = step[side];
  const colour = runs?.error || runs?.unfinished ? "var(--bad)" : "var(--ok)";
  return (
    <td class="tw:[font-variant-numeric:tabular-nums]">
      {runsWords(runs)}
      {runs && !runs.unfinished ? (
        <i class={BAR} style={{ width: `${barWidth(runs, longest)}%`, background: colour }} />
      ) : null}
    </td>
  );
}

interface StatesProps {
  found: ExecutionComparison;
  other: PageExecution;
  machine: string;
  days: DayWindow;
  /** Opens a state's step, when this execution went through it. */
  onState: (name: string) => void;
}

function StatesTable({ found, other, machine, days, onState }: StatesProps) {
  const [isShort, setIsShort] = useState(opensOnDifferences(found.steps));
  const differing = found.steps.filter((step) => step.kind !== "same");
  const shown = isShort ? differing : found.steps;
  const longest = longestOf(found.steps);
  return (
    <div class="tw:min-w-0">
      <PartHead title="State by state">
        {differing.length && differing.length < found.steps.length ? (
          <button type="button" class={GHOST} aria-pressed={isShort} onClick={() => setIsShort(!isShort)}>
            {isShort
              ? `Show all ${found.steps.length} states`
              : `Only the ${differing.length} that ${differing.length === 1 ? "differs" : "differ"}`}
          </button>
        ) : null}
      </PartHead>
      <table class={`${SFN_TABLE} aa-sfn-compared`}>
        <colgroup>
          <col class="tw:w-[24%]" />
          <col class="tw:w-[21%]" />
          <col class="tw:w-[21%]" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">
              <ColumnHead execution={found.this} machine={machine} days={days} />
            </th>
            <th scope="col">
              <ColumnHead execution={other} machine={machine} days={days} />
            </th>
            <th scope="col">Here, compared with there</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((step) => (
            <tr key={step.state}>
              <th scope="row" style={{ paddingLeft: `${10 + step.depth * INDENT_PX}px` }}>
                {step.this ? (
                  <button type="button" class={STATE_NAME} title="See its step" onClick={() => onState(step.state)}>
                    {step.state}
                  </button>
                ) : (
                  <span class="tw:font-mono tw:text-[.8rem] tw:text-muted">{step.state}</span>
                )}
              </th>
              <Took step={step} side="this" longest={longest} />
              <Took step={step} side="other" longest={longest} />
              <td class={`${DIFFERENCE} aa-t-${differenceTone(step)}`}>{step.words}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InputsTable({ inputs, other }: { inputs: InputDifference[]; other: PageExecution }) {
  if (!inputs.length) {
    return <p class={QUIET}>Their inputs have the same fields; the values in them aren't compared.</p>;
  }
  return (
    <div class="tw:min-w-0">
      <PartHead title="Input fields that differ">values that only differ aren't listed</PartHead>
      <table class={`${SFN_TABLE} aa-sfn-inputs`}>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Here</th>
            <th scope="col">{`In ${other.name}`}</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {inputs.map((input) => (
            <tr key={input.path}>
              <th scope="row" class="tw:font-mono tw:text-[.8rem]">
                {input.path}
              </th>
              <td class="tw:font-mono tw:text-[.8rem]">{input.this || "—"}</td>
              <td class="tw:font-mono tw:text-[.8rem]">{input.other || "—"}</td>
              <td class="tw:text-warn">{INPUT_WORDS[input.kind]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface CompareProps {
  ask: CompareAsk;
  /** Counts the times it was asked to read afresh. */
  readings?: number;
  onOther: (other: string) => void;
  onState: (name: string) => void;
  fixPlace: FixPlace;
}

/** The execution `ask` names beside another. */
export function CompareView({ ask, readings = 0, onOther, onState, fixPlace }: CompareProps) {
  const base = compareAddress(ask);
  const read = useRead<ExecutionComparison>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const found = read.data;
  const { machine, other, days = USUAL_DAYS } = ask;
  return (
    <div class="aa-sfn-compare tw:flex tw:flex-col tw:gap-3.5" aria-busy={read.reading}>
      {read.error ? <Trouble>{`Couldn't compare it: ${read.error}`}</Trouble> : null}
      {read.error && other ? (
        <button type="button" class={`${GHOST} tw:w-fit`} onClick={() => onOther("")}>
          Compare with the last that succeeded
        </button>
      ) : null}
      {!found && read.reading ? <Waiting service="stepfunctions">Reading both histories…</Waiting> : null}
      {found && !read.error ? (
        <>
          <OtherPicker found={found} other={other} onOther={onOther} />
          <VerdictPanel verdict={found.verdict} findings={found.findings} links={[]} />
          {found.partial ? (
            <p class={`${B_NOTE} aa-b-warn`}>
              One of them has a longer history than was read, so its later states may be missing here.
            </p>
          ) : null}
          {found.other ? (
            <>
              {found.steps.length ? (
                <StatesTable
                  key={found.other.arn}
                  found={found}
                  other={found.other}
                  machine={machine}
                  days={days}
                  onState={onState}
                />
              ) : null}
              <InputsTable inputs={found.inputs} other={found.other} />
              {found.findings.length ? <Fixes findings={found.findings} passing={[]} empty="" {...fixPlace} /> : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

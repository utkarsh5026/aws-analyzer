/**
 * The state picked on a state machine's graph, as the console's side panel shows it and more: what it is and does, the
 * things it calls in any service (each a link to its page), where it goes next and on what, its Retry and Catch
 * rules, its time limits, how it and what it calls limit each other, what the graph's colouring found there (the
 * failures that stopped at it, its time, how it went in the execution open), and its own Amazon States Language.
 */

import { ArrowRight, Copy, CornerDownRight, TriangleAlert, X } from "lucide-preact";
import type { MachinePage, PageMarks, StateLine } from "../../api/stepfunctions";
import { copyText } from "../../blocks/actions";
import type { DayWindow } from "../../lib/dayWindow";
import { DEFINITION_TAB, enclosing, MARK_WORDS, machinePage, secondsWords, shareWords } from "../../lib/machinePage";
import { JsonText } from "../Coloured";
import { Icon } from "../Icon";
import { B_PRE, GHOST, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { CalleeName } from "./CalleeName";

const ROW =
  "tw:grid tw:grid-cols-[110px_minmax(0,1fr)] tw:gap-x-3 tw:py-1.5 tw:border-t tw:border-line tw:text-[.84rem]";
const LABEL = "tw:text-muted tw:text-[.78rem]";
const MONO = "tw:font-mono tw:text-[.78rem]";

function Row({ label, children }: { label: string; children: preact.ComponentChildren }) {
  return (
    <div class={ROW}>
      <dt class={LABEL}>{label}</dt>
      <dd class="tw:m-0 tw:min-w-0">{children}</dd>
    </div>
  );
}

function Callees({ state, days }: { state: StateLine; days: DayWindow }) {
  return (
    <>
      {state.calls.map((callee) => (
        <Row key={`${callee.kind}|${callee.reference}|${callee.chosen_by}`} label={callee.title}>
          <span class="tw:flex tw:flex-col tw:gap-0.5">
            <CalleeName callee={callee} days={days} />
            {callee.action ? <span class="tw:text-[.76rem] tw:text-muted">{callee.action}</span> : null}
          </span>
        </Row>
      ))}
    </>
  );
}

function NextSteps({ state, onPick }: { state: StateLine; onPick: (name: string) => void }) {
  if (!state.next.length && !state.ends) return null;
  return (
    <Row label="Goes to">
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1">
        {state.next.map((step) => (
          <li key={`${step.target}|${step.label}`} class="tw:flex tw:items-baseline tw:gap-1.5 tw:min-w-0">
            <Icon of={step.kind === "catch" ? CornerDownRight : ArrowRight} alone />
            <button
              type="button"
              class="tw:p-0 tw:border-0 tw:bg-transparent tw:text-accent tw:cursor-pointer tw:font-mono tw:text-[.78rem] tw:hover:underline"
              onClick={() => onPick(step.target)}
            >
              {step.target}
            </button>
            {step.label ? (
              <span class={`tw:text-[.76rem] ${step.kind === "catch" ? "tw:text-bad" : "tw:text-muted"}`}>
                {step.kind === "catch" ? `on ${step.label}` : step.label}
              </span>
            ) : null}
          </li>
        ))}
        {state.ends ? <li class="tw:text-muted tw:text-[.78rem]">The workflow can end here</li> : null}
      </ul>
    </Row>
  );
}

function Rules({ label, rules, empty }: { label: string; rules: string[]; empty: string }) {
  return (
    <Row label={label}>
      {rules.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {rules.map((rule) => (
            <li key={rule} class={MONO}>
              {rule}
            </li>
          ))}
        </ul>
      ) : (
        <span class="tw:text-muted tw:text-[.8rem]">{empty}</span>
      )}
    </Row>
  );
}

function limitsWords(state: StateLine): string {
  const parts = [];
  if (state.timeout !== null) parts.push(`gives up after ${secondsWords(state.timeout)}`);
  if (state.heartbeat !== null) parts.push(`heartbeat every ${secondsWords(state.heartbeat)}`);
  if (state.max_concurrency !== null) {
    parts.push(state.max_concurrency ? `at most ${state.max_concurrency} at once` : "no limit on how many at once");
  }
  if (state.distributed) parts.push("distributed");
  return parts.join(" · ");
}

function isTask(state: StateLine): boolean {
  return state.type === "Task" || state.type === "Map" || state.type === "Parallel";
}

function ColouringFound({ marks, name }: { marks: PageMarks | null; name: string }) {
  if (!marks) return null;
  const mark = marks.states[name];
  const note = marks.notes[name];
  const groups = marks.groups.filter((group) => group.state === name);
  const timing = marks.timings.find((each) => each.name === name);
  const step = marks.failed_step?.state === name ? marks.failed_step : null;
  if (!(mark || note || groups.length || timing || step)) return null;
  return (
    <Row label={marks.by === "execution" ? "In this execution" : marks.by === "timings" ? "Its time" : "Failures"}>
      <div class="tw:flex tw:flex-col tw:gap-1 tw:text-[.82rem]">
        {mark || note ? <span>{[mark ? MARK_WORDS[mark] : "", note].filter(Boolean).join(" · ")}</span> : null}
        {timing ? (
          <span class="tw:text-muted">
            {`median ${secondsWords(timing.median)}, longest ${secondsWords(timing.longest)}`}
            {timing.share !== null ? `, ${shareWords(timing.share)} of the time` : ""}
          </span>
        ) : null}
        {groups.map((group) => (
          <span key={`${group.error}|${group.cause}`} class="tw:text-bad">
            {`${group.count} × ${group.error}${group.cause ? `: ${group.cause}` : ""}`}
          </span>
        ))}
        {step ? <span class="tw:text-bad tw:break-words">{`${step.error}: ${step.cause}`}</span> : null}
      </div>
    </Row>
  );
}

export interface StatePanelProps {
  page: MachinePage;
  state: StateLine;
  marks: PageMarks | null;
  onPick: (name: string) => void;
  onClose: () => void;
}

/** The panel of the state picked. */
export function StatePanel({ page, state, marks, onPick, onClose }: StatePanelProps) {
  const path = enclosing(page, state.name);
  const limits = limitsWords(state);
  return (
    <section class={`${OV_PANEL} aa-sfn-state tw:min-w-0`} aria-label={`State ${state.name}`}>
      <div class={OV_PANEL_HEAD}>
        <h2 class="tw:flex tw:items-center tw:gap-2 tw:min-w-0">
          <code class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{state.name}</code>
        </h2>
        <button type="button" class={GHOST} aria-label="Close the state's details" onClick={onClose}>
          <Icon of={X} alone />
        </button>
      </div>
      <p class="tw:m-0 tw:text-muted tw:text-[.82rem]">
        {[state.kind, path.length ? `inside ${path.join(" › ")}` : ""].filter(Boolean).join(" · ")}
      </p>
      {state.tone === "warn" ? (
        <p class="tw:mt-2 tw:mb-0 tw:flex tw:items-center tw:gap-1.5 tw:text-warn tw:text-[.84rem]">
          <Icon of={TriangleAlert} alone />
          {state.why}
        </p>
      ) : null}
      {state.comment ? <p class="tw:mt-2 tw:mb-0 tw:text-[.84rem]">{state.comment}</p> : null}
      <dl class="tw:mt-2.5 tw:mb-0">
        <Callees state={state} days={page} />
        <NextSteps state={state} onPick={onPick} />
        {isTask(state) ? (
          <>
            <Rules label="Retries" rules={state.retries} empty="None: one failure and the state fails" />
            <Rules label="Catches" rules={state.catches} empty="None: a failure ends the execution" />
          </>
        ) : null}
        {limits ? <Row label="Limits">{limits}</Row> : null}
        {state.limits.map((limit) => (
          <Row key={limit} label="Against its callee">
            <span class="tw:text-[.82rem]">{limit}</span>
          </Row>
        ))}
        <ColouringFound marks={marks} name={state.name} />
      </dl>
      {state.source ? (
        <details class="tw:mt-2.5">
          <summary class="tw:cursor-pointer tw:text-[.82rem] tw:text-muted">Its Amazon States Language</summary>
          <div class={`${B_PRE} tw:mt-2`}>
            <button
              type="button"
              class={`${GHOST} tw:absolute tw:top-1.5 tw:right-1.5`}
              aria-label="Copy the state's definition"
              onClick={() => copyText(state.source)}
            >
              <Icon of={Copy} alone />
            </button>
            <pre class="tw:text-[.76rem] tw:max-h-72">
              <JsonText text={state.source} />
            </pre>
          </div>
          <p class="tw:mt-1.5 tw:mb-0 tw:text-[.8rem]">
            <a href={machinePage(page.machine.name, DEFINITION_TAB, page, { state: state.name })}>
              See it in the whole definition
            </a>
          </p>
        </details>
      ) : (
        <p class={QUIET}>Its definition couldn't be read as JSON.</p>
      )}
    </section>
  );
}

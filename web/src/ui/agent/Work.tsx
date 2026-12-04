/**
 * The agent's work on a question, as it happens and after: its plan as a checklist that ticks itself off, then a
 * timeline of what it did, the model's words and each tool call, a line each that opens to what the call covered, the
 * AWS operations it read with, the commands to look closer and the data it handed the model. A call's line carries its
 * ref (#3), which an answer's citations point at: a citation opens the line and lights it up.
 */

import { Check, ChevronRight, CircleSlash, Hand, X } from "lucide-preact";
import type { AgentCall, NextCall, PlanStep } from "../../api/agent";
import { JsonTree } from "../../blocks/JsonTree";
import { planProgress, refAnchor, seconds, type WorkItem } from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { openInNewTab } from "../../state";
import { SPIN } from "../look";
import { ServiceBadges } from "./parts";

const PLAN = [
  "aa-ag-plan tw:flex tw:flex-col tw:gap-2.5 tw:py-3.5 tw:px-4 tw:border tw:border-line tw:rounded-2xl",
  "tw:bg-surface tw:[box-shadow:var(--shadow)]",
].join(" ");
const PLAN_BAR = "aa-ag-plan-bar tw:relative tw:h-1 tw:rounded-full tw:bg-paper-2 tw:overflow-hidden";
const PLAN_FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-full tw:bg-accent",
  "tw:[transition:width_.5s_cubic-bezier(.2,.8,.2,1)] tw:motion-reduce:[transition:none]",
].join(" ");
const PLAN_STEP = [
  "aa-ag-plan-step tw:flex tw:items-start tw:gap-2.5 tw:text-[.9rem] tw:leading-[1.45]",
  "tw:[&.aa-done]:text-muted tw:[&.aa-now]:text-ink tw:[&.aa-now]:font-medium tw:[&.aa-later]:text-muted",
].join(" ");
const TICK = [
  "tw:grid tw:place-items-center tw:flex-none tw:w-[18px] tw:h-[18px] tw:mt-px tw:rounded-full",
  "tw:[.aa-done_&]:bg-accent tw:[.aa-done_&]:text-surface tw:[.aa-done_&]:[animation:aa-pop_.3s_ease_both]",
  "tw:[.aa-later_&]:border-[1.5px] tw:[.aa-later_&]:border-line-2 tw:motion-reduce:[animation:none]",
].join(" ");

/** The plan as a checklist, with how far it's got. */
export function Plan({ plan, live }: { plan: PlanStep[]; live: boolean }) {
  if (!plan.length) return null;
  const progress = planProgress(plan);
  const share = Math.round((progress.done / Math.max(progress.total, 1)) * 100);
  return (
    <section class={PLAN} aria-label="Plan">
      <header class="tw:flex tw:items-center tw:justify-between tw:gap-3">
        <span class="tw:text-[.78rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.1em] tw:text-muted">Plan</span>
        <span class="tw:text-[.8rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
          {progress.done} of {progress.total} done
        </span>
      </header>
      <span class={PLAN_BAR} aria-hidden="true">
        <span class={PLAN_FILL} style={{ width: `${share}%` }} />
      </span>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5">
        {plan.map((step) => {
          const now = step.status === "in_progress";
          const place = step.status === "completed" ? "aa-done" : now ? "aa-now" : "aa-later";
          return (
            <li key={step.text} class={`${PLAN_STEP} ${place}`}>
              <span class={TICK} aria-hidden="true">
                {step.status === "completed" ? <Check size={11} strokeWidth={3} /> : null}
                {now ? (
                  <span class={`${SPIN} tw:[&]:w-[18px] tw:[&]:h-[18px]${live ? "" : " tw:[animation:none]"}`} />
                ) : null}
              </span>
              <span>{step.text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const STEP = [
  "aa-ag-step tw:relative tw:pl-9 tw:[&:not(:last-child)]:pb-3",
  "tw:before:absolute tw:before:left-[13px] tw:before:top-7 tw:before:bottom-0 tw:before:w-px tw:before:bg-line",
  "tw:last:before:hidden tw:[animation:aa-rise_.35s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const NODE = [
  "aa-ag-node tw:absolute tw:left-0 tw:top-0.5 tw:grid tw:place-items-center tw:w-[27px] tw:h-[27px]",
  "tw:rounded-full tw:border tw:bg-surface",
  "tw:[&.aa-ok]:border-line-2 tw:[&.aa-ok]:text-accent tw:[&.aa-err]:border-bad tw:[&.aa-err]:text-bad",
  "tw:[&.aa-off]:border-line-2 tw:[&.aa-off]:text-muted tw:[&.aa-ask]:border-warn tw:[&.aa-ask]:text-warn",
  "tw:[&.aa-run]:border-accent tw:[&.aa-think]:border-line tw:[&.aa-think]:text-muted",
  "tw:[&.aa-ok]:[animation:aa-ag-grow_.35s_cubic-bezier(.2,.8,.2,1)_both] tw:motion-reduce:[animation:none]",
  "tw:[&.aa-run]:after:[content:''] tw:[&.aa-run]:after:absolute tw:[&.aa-run]:after:inset-[-1px] tw:[&.aa-run]:after:rounded-full",
  "tw:[&.aa-run]:after:border tw:[&.aa-run]:after:border-accent tw:[&.aa-run]:after:[animation:aa-ag-ping_1.6s_ease-out_infinite]",
  "tw:motion-reduce:[&.aa-run]:after:hidden",
].join(" ");
const CALL = [
  "aa-ag-call tw:rounded-xl tw:border tw:border-transparent",
  "tw:[transition:background-color_.3s_ease,border-color_.3s_ease] tw:motion-reduce:[transition:none]",
  "tw:[&.aa-lit]:bg-accent-soft tw:[&.aa-lit]:border-accent tw:[&.aa-lit]:[animation:aa-ag-flash_.9s_ease-out_2]",
  "tw:[&_>_summary]:list-none tw:[&_>_summary::-webkit-details-marker]:hidden",
].join(" ");
const CALL_HEAD = [
  "tw:flex tw:flex-wrap tw:items-center tw:gap-x-2.5 tw:gap-y-1 tw:py-1 tw:px-2 tw:-mx-2 tw:rounded-lg",
  "tw:cursor-pointer tw:hover:bg-paper",
].join(" ");
const REF = [
  "aa-ag-ref tw:inline-grid tw:place-items-center tw:min-w-6 tw:h-5 tw:px-1.5 tw:rounded-md",
  "tw:bg-paper-2 tw:text-muted tw:[font:600_.7rem/1_var(--mono)]",
].join(" ");
const CALL_CODE = "tw:text-muted tw:[font:.78rem_var(--mono)] tw:[overflow-wrap:anywhere]";
const FOUND = [
  "aa-ag-found tw:mt-0.5 tw:mb-0 tw:text-[.86rem] tw:leading-[1.5] tw:text-ink tw:opacity-[.88]",
  "tw:[&.aa-err]:text-bad tw:[&.aa-err]:opacity-100",
].join(" ");
const DETAIL = [
  "aa-ag-detail tw:grid tw:grid-cols-[90px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-2 tw:mt-2 tw:mb-1 tw:py-3",
  "tw:px-3.5 tw:rounded-xl tw:bg-paper tw:border tw:border-line tw:text-[.84rem]",
  "tw:[&_dt]:text-muted tw:[&_dt]:text-[.74rem] tw:[&_dt]:uppercase tw:[&_dt]:[letter-spacing:.08em]",
  "tw:[&_dt]:pt-0.5 tw:[&_dd]:m-0 tw:[&_dd]:min-w-0",
].join(" ");
const OP =
  "tw:inline-block tw:mr-1.5 tw:mb-1 tw:py-px tw:px-1.5 tw:rounded tw:bg-surface tw:border tw:border-line tw:[font:.72rem_var(--mono)]";
const LOOK = [
  "aa-ag-look tw:inline-flex tw:items-center tw:gap-1 tw:max-w-full tw:py-0.5 tw:px-2 tw:mr-1.5 tw:mb-1",
  "tw:border tw:border-line-2 tw:rounded-md tw:bg-surface tw:cursor-pointer tw:text-ink tw:hover:border-accent",
  "tw:[&:is(html_*)]:[font:.76rem_var(--mono)] tw:[&_span]:overflow-hidden tw:[&_span]:text-ellipsis tw:[&_span]:whitespace-nowrap",
].join(" ");

function NodeMark({ state }: { state: AgentCall["state"] }) {
  if (state === "run") return <span class={SPIN} role="img" aria-label="Running" />;
  if (state === "ok") return <Check size={14} strokeWidth={2.6} aria-label="Done" />;
  if (state === "err") return <X size={14} strokeWidth={2.6} aria-label="Failed" />;
  if (state === "ask") return <Hand size={13} strokeWidth={2.2} aria-label="Waiting for you" />;
  return <CircleSlash size={13} strokeWidth={2.2} aria-label="Not run" />;
}

function found(call: AgentCall): string {
  if (call.state === "run") return "";
  if (call.state === "ask") return "Waiting for your choice before it reads this.";
  if (call.refused) return `Not run: ${call.refused.replace("_", " ")}.`;
  return call.error ?? call.summary;
}

/** A command worth running next: a button opening it on its page in a new tab, else the call to copy. */
export function LookCloser({ next }: { next: NextCall }) {
  const link = next.link;
  if (!link) return <code class="tw:block tw:text-[.74rem]">{next.call}</code>;
  return (
    <button
      type="button"
      class={LOOK}
      title={`${next.call}: opens in a new tab`}
      onClick={() => openInNewTab(openRoute(link.service, link.command, link.args))}
    >
      <span>{link.command}</span>
      <span class="tw:[font-family:var(--sans)] tw:text-muted">· {next.shows}</span>
    </button>
  );
}

function CallDetail({ call }: { call: AgentCall }) {
  const operations = call.reads.filter((read) => read.includes(":"));
  return (
    <dl class={DETAIL}>
      {call.covered ? (
        <>
          <dt>Covered</dt>
          <dd>{call.covered}</dd>
        </>
      ) : null}
      {operations.length ? (
        <>
          <dt>Reads</dt>
          <dd>
            {operations.map((operation) => (
              <span key={operation} class={OP}>
                {operation}
              </span>
            ))}
          </dd>
        </>
      ) : null}
      {call.code ? (
        <>
          <dt>Code</dt>
          <dd>
            <pre class="tw:m-0 tw:p-2.5 tw:rounded-lg tw:bg-surface tw:border tw:border-line tw:overflow-auto tw:[font:.76rem_var(--mono)]">
              {call.code}
            </pre>
          </dd>
        </>
      ) : null}
      {call.next.length ? (
        <>
          <dt>Look closer</dt>
          <dd>
            {call.next.map((next) => (
              <LookCloser key={next.call} next={next} />
            ))}
          </dd>
        </>
      ) : null}
      {call.result !== null || call.result_cut ? (
        <>
          <dt>Data</dt>
          <dd>
            {call.result_cut ? (
              <span class="tw:text-muted">
                Too long to show here: the notebook's <code>transcript()</code> has all of it.
              </span>
            ) : (
              <div class="tw:max-h-[340px] tw:overflow-auto">
                <JsonTree value={call.result} openLevels={1} />
              </div>
            )}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

function CallLine({ call, lit }: { call: AgentCall; lit: boolean }) {
  return (
    <details class={`${CALL}${lit ? " aa-lit" : ""}`} id={call.ref ? refAnchor(call.ref) : undefined}>
      <summary class={CALL_HEAD}>
        <ChevronRight
          class="aa-ag-chev tw:text-muted tw:[[open]_>_summary_&]:rotate-90 tw:[transition:transform_.15s]"
          size={14}
          aria-hidden="true"
        />
        {call.ref ? <span class={REF}>{call.ref}</span> : null}
        <ServiceBadges codes={call.services} size={16} />
        <span class="tw:font-medium tw:text-[.92rem]">{call.words}</span>
        <code class={CALL_CODE}>{call.call}</code>
        {call.state !== "run" ? (
          <span class="tw:ml-auto tw:text-muted tw:text-[.76rem] tw:[font-variant-numeric:tabular-nums]">
            {seconds(call.seconds)}
          </span>
        ) : null}
      </summary>
      <CallDetail call={call} />
    </details>
  );
}

/** One step of the timeline: the model's words, or a tool call with what it found under it. */
function Step({ item, lit }: { item: WorkItem; lit: number }) {
  if (item.kind === "thinking") {
    return (
      <li class={STEP}>
        <span class={`${NODE} aa-think`} aria-hidden="true">
          <span class="tw:w-1.5 tw:h-1.5 tw:rounded-full tw:bg-current" />
        </span>
        <p class="tw:m-0 tw:pt-1 tw:text-[.92rem] tw:italic tw:text-muted tw:leading-[1.55]">{item.text}</p>
      </li>
    );
  }
  const { call } = item;
  const said = found(call);
  return (
    <li class={`${STEP}${call.within ? " tw:ml-6" : ""}`}>
      <span class={`${NODE} aa-${call.state}`}>
        <NodeMark state={call.state} />
      </span>
      <CallLine call={call} lit={lit === call.ref && call.ref > 0} />
      {said ? <p class={`${FOUND}${call.error ? " aa-err" : ""}`}>{said}</p> : null}
    </li>
  );
}

/** The timeline of the agent's work. `lit` is the ref a citation just pointed at. */
export function Steps({ items, lit }: { items: WorkItem[]; lit: number }) {
  return (
    <ol class="aa-ag-steps tw:m-0 tw:p-0 tw:list-none">
      {items.map((item, index) => (
        <Step key={item.kind === "call" ? item.call.key : `t${index}`} item={item} lit={lit} />
      ))}
    </ol>
  );
}

/**
 * The agent's work on a question, as it happens and after, drawn in the Sources column beside the conversation: its
 * plan as a short checklist, then each tool call as a numbered source (the number an answer's citations use), a line
 * saying what it did and what it found. The source a citation points at opens in place: what the call covered, the
 * AWS operations it read with, the commands to look closer and the data it handed the model. While the agent works,
 * its thoughts show between the calls.
 */

import { ArrowUpRight, Check, CircleSlash, Hand, X } from "lucide-preact";
import { useContext } from "preact/hooks";
import type { AgentCall, NextCall, PlanStep } from "../../api/agent";
import { JsonTree } from "../../blocks/JsonTree";
import { planProgress, refAnchor, seconds, type WorkItem } from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { SPIN } from "../look";
import { OpenLink } from "./opening";

const PLAN_STEP = [
  "aa-ag-plan-step tw:flex tw:items-start tw:gap-2 tw:text-[.84rem] tw:leading-[1.45]",
  "tw:[&.aa-done]:text-muted tw:[&.aa-now]:text-ink tw:[&.aa-later]:text-muted",
].join(" ");
const TICK = [
  "tw:grid tw:place-items-center tw:flex-none tw:w-3.5 tw:h-3.5 tw:mt-[3px] tw:rounded-full",
  "tw:[.aa-done_&]:text-accent tw:[.aa-later_&]:border tw:[.aa-later_&]:border-line-2",
].join(" ");

/** The plan as a short checklist, with how far it's got. */
export function Plan({ plan, live }: { plan: PlanStep[]; live: boolean }) {
  if (!plan.length) return null;
  const progress = planProgress(plan);
  return (
    <section
      class="aa-ag-plan tw:flex tw:flex-col tw:gap-1.5 tw:pb-4 tw:mb-1 tw:border-b tw:border-line"
      aria-label="Plan"
    >
      <p class="tw:m-0 tw:flex tw:justify-between tw:text-[.78rem] tw:text-muted">
        <span class="tw:font-medium">Plan</span>
        <span class="tw:[font-variant-numeric:tabular-nums]">
          {progress.done} of {progress.total} done
        </span>
      </p>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1">
        {plan.map((step) => {
          const now = step.status === "in_progress";
          const place = step.status === "completed" ? "aa-done" : now ? "aa-now" : "aa-later";
          return (
            <li key={step.text} class={`${PLAN_STEP} ${place}`}>
              <span class={TICK} aria-hidden="true">
                {step.status === "completed" ? <Check size={13} strokeWidth={2.6} /> : null}
                {now ? <span class={`${SPIN} tw:[&]:w-3.5 tw:[&]:h-3.5${live ? "" : " tw:[animation:none]"}`} /> : null}
              </span>
              <span>{step.text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const LOOK = [
  "aa-ag-look tw:inline tw:p-0 tw:border-0 tw:[background:none] tw:cursor-pointer tw:text-accent-deep",
  "tw:[&:is(html_*)]:[font:.84rem_var(--sans)] tw:hover:underline tw:underline-offset-[3px] tw:text-left",
].join(" ");

/** A command worth running next: a link opening it on its page (OpenLink says where), else the call to copy. */
export function LookCloser({ next }: { next: NextCall }) {
  const link = next.link;
  const open = useContext(OpenLink);
  if (!link) return <code class="tw:text-[.78rem]">{next.call}</code>;
  return (
    <button
      type="button"
      class={LOOK}
      title={next.call}
      onClick={() => open(openRoute(link.service, link.command, link.args))}
    >
      {next.shows || next.call}
      <ArrowUpRight size={12} class="tw:inline tw:ml-0.5 tw:align-[-1px]" aria-hidden="true" />
    </button>
  );
}

const DETAIL = [
  "aa-ag-detail tw:grid tw:grid-cols-[72px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-2 tw:mt-2.5 tw:text-[.8rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:min-w-0",
].join(" ");
const OP = "tw:inline-block tw:mr-2 tw:text-muted tw:[font:.74rem_var(--mono)]";

function CallDetail({ call }: { call: AgentCall }) {
  const operations = call.reads.filter((read) => read.includes(":"));
  return (
    <dl class={DETAIL}>
      <dt>Call</dt>
      <dd>
        <code class="tw:[font:.76rem_var(--mono)] tw:[overflow-wrap:anywhere]">{call.call}</code>
      </dd>
      {call.covered ? (
        <>
          <dt>Covered</dt>
          <dd>{call.covered}</dd>
        </>
      ) : null}
      {operations.length ? (
        <>
          <dt>AWS reads</dt>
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
            <pre class="tw:m-0 tw:p-2.5 tw:rounded-lg tw:bg-paper tw:overflow-auto tw:[font:.74rem_var(--mono)]">
              {call.code}
            </pre>
          </dd>
        </>
      ) : null}
      {call.next.length ? (
        <>
          <dt>Look closer</dt>
          <dd class="tw:flex tw:flex-col tw:items-start tw:gap-0.5">
            {call.next.map((next) => (
              <LookCloser key={next.call} next={next} />
            ))}
          </dd>
        </>
      ) : null}
      {call.result !== null || call.result_cut ? (
        <>
          <dt class="tw:col-span-2">Returned</dt>
          <dd class="tw:col-span-2 tw:-mt-1">
            {call.result_cut ? (
              <span class="tw:text-muted">
                Too long to show here: the notebook's <code>transcript()</code> has all of it.
              </span>
            ) : (
              <div class="tw:max-h-[300px] tw:overflow-auto tw:text-[.78rem]">
                <JsonTree value={call.result} openLevels={1} />
              </div>
            )}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

function found(call: AgentCall): string {
  if (call.state === "run") return "";
  if (call.state === "ask") return "Waiting for your choice before it reads this.";
  if (call.refused) return `Not run: ${call.refused.replace("_", " ")}.`;
  return call.error ?? call.summary;
}

const SOURCE = [
  "aa-ag-call tw:relative tw:py-2.5 tw:px-3 tw:-mx-3 tw:rounded-lg",
  "tw:[transition:background-color_.25s] tw:motion-reduce:[transition:none]",
  "tw:[&.aa-picked]:bg-accent-soft tw:[&.aa-within]:ml-3",
].join(" ");
const SOURCE_HEAD = [
  "tw:grid tw:grid-cols-[22px_minmax(0,1fr)_auto] tw:gap-x-2 tw:w-full tw:p-0 tw:border-0 tw:[background:none]",
  "tw:text-left tw:cursor-pointer tw:[&:is(html_*)]:[font:inherit] tw:[&:is(html_*)]:text-ink",
].join(" ");
const REF = [
  "aa-ag-ref tw:pt-px tw:[font:500_.76rem/1.6_var(--mono)] tw:text-accent-deep",
  "tw:[.aa-err_&]:text-bad tw:[.aa-off_&]:text-muted tw:[.aa-ask_&]:text-warn",
].join(" ");

/** What stands in for a source's number: its state, while it has none yet or when it didn't read. */
function StateMark({ state }: { state: AgentCall["state"] }) {
  if (state === "run") return <span class={`${SPIN} tw:[&]:w-3.5 tw:[&]:h-3.5`} role="img" aria-label="Running" />;
  if (state === "err") return <X size={14} strokeWidth={2.4} aria-label="Failed" />;
  if (state === "ask") return <Hand size={13} strokeWidth={2.2} aria-label="Waiting for you" />;
  if (state === "off") return <CircleSlash size={13} strokeWidth={2.2} aria-label="Not run" />;
  return null;
}

/** One source: its number, what the call did and found, opening in place to the rest. */
function Source({ call, picked, onPick }: { call: AgentCall; picked: boolean; onPick: (ref: number) => void }) {
  const said = found(call);
  const mark = call.state === "ok" && call.ref ? null : <StateMark state={call.state} />;
  const classes = [SOURCE, `aa-${call.state}`, picked ? "aa-picked" : "", call.within ? "aa-within" : ""];
  return (
    <li class={classes.join(" ")} id={call.ref ? refAnchor(call.ref) : undefined}>
      <button
        type="button"
        class={SOURCE_HEAD}
        aria-expanded={picked}
        onClick={() => onPick(picked ? 0 : call.ref)}
        disabled={!call.ref}
      >
        <span class={REF}>{mark ?? call.ref}</span>
        <span class="tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0">
          <span class="tw:text-[.88rem] tw:leading-[1.4]">{call.words}</span>
          {said ? (
            <span
              class={`tw:text-[.8rem] tw:leading-[1.45] ${call.error ? "tw:text-bad" : "tw:text-muted"} tw:[overflow-wrap:anywhere]`}
            >
              {said}
            </span>
          ) : null}
        </span>
        <span class="tw:pt-0.5 tw:text-muted tw:[font:.74rem_var(--mono)] tw:[font-variant-numeric:tabular-nums]">
          {call.state === "run" ? "" : seconds(call.seconds)}
        </span>
      </button>
      {picked ? (
        <div class="tw:pl-[30px]">
          <CallDetail call={call} />
        </div>
      ) : null}
    </li>
  );
}

/** The sources of an answer, or of the question being worked on. `picked` is the ref open, 0 for none. */
export function Sources({
  items,
  picked,
  onPick,
}: {
  items: WorkItem[];
  picked: number;
  onPick: (ref: number) => void;
}) {
  return (
    <ol class="aa-ag-steps tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col">
      {items.map((item, index) =>
        item.kind === "thinking" ? (
          <li key={`t${index}`} class="tw:py-2 tw:pl-[30px] tw:text-[.82rem] tw:italic tw:text-muted tw:leading-[1.5]">
            {item.text}
          </li>
        ) : (
          <Source
            key={item.call.key}
            call={item.call}
            picked={picked > 0 && picked === item.call.ref}
            onPick={onPick}
          />
        ),
      )}
    </ol>
  );
}

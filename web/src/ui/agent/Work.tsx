/**
 * The agent's work on a question, told the way a colleague would: its plan as a short checklist, what it says between
 * the steps as ordinary text, each step as a sentence ("Read orders-etl's errors") with the badges of the AWS services
 * it reads and what it found, and each helper agent it started as a card, side by side, with its task, its own steps
 * and what it reported. A step opens in place to the rest: what it covered and the pages to look closer, with
 * the tool, the AWS operations and the data it returned folded behind it. While the agent works the trail is open
 * and fills in; once it has answered, it folds into one line (how long, how many steps, the services), open again with
 * a click or when a citation in the answer points into it.
 */

import { ArrowUpRight, Bot, Check, ChevronRight, CircleSlash, Hand, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import type { AgentCall, NextCall, PlanStep } from "../../api/agent";
import { JsonTree } from "../../blocks/JsonTree";
import {
  type Helper,
  helperDoing,
  planProgress,
  refAnchor,
  seconds,
  sentence,
  serviceLook,
  servicesOf,
  type WorkItem,
  workBlocks,
  workedLine,
} from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { CodeText } from "../Coloured";
import { SHINE, SPIN } from "../look";
import { OpenLink } from "./opening";
import { ServiceBadges } from "./parts";

const PLAN = [
  "aa-ag-plan tw:flex tw:flex-col tw:gap-1.5 tw:w-fit tw:max-w-full tw:py-2.5 tw:px-3.5 tw:rounded-lg",
  "tw:border tw:border-line tw:bg-surface",
].join(" ");
const PLAN_STEP = [
  "aa-ag-plan-step tw:flex tw:items-start tw:gap-2 tw:text-[.86rem] tw:leading-[1.45]",
  "tw:[&.aa-done]:text-muted tw:[&.aa-now]:text-ink tw:[&.aa-now]:font-medium tw:[&.aa-later]:text-muted",
].join(" ");
const TICK = [
  "tw:grid tw:place-items-center tw:flex-none tw:w-3.5 tw:h-3.5 tw:mt-[3px] tw:rounded-full",
  "tw:[.aa-done_&]:text-ok tw:[.aa-later_&]:border tw:[.aa-later_&]:border-line-2",
].join(" ");

/** The plan as a short checklist, with how far it's got. */
export function Plan({ plan, live }: { plan: PlanStep[]; live: boolean }) {
  if (!plan.length) return null;
  const progress = planProgress(plan);
  return (
    <section class={PLAN} aria-label="Plan">
      <p class="tw:m-0 tw:text-[.76rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
        <span class="tw:font-medium">Plan</span> · {progress.done} of {progress.total} done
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
  "aa-ag-detail tw:grid tw:grid-cols-[84px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-2 tw:mt-2 tw:mb-1 tw:py-3 tw:px-3.5",
  "tw:rounded-lg tw:bg-surface tw:border tw:border-line tw:text-[.8rem] tw:[font-family:var(--sans)]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:min-w-0",
].join(" ");
const OPERATION = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:mr-1.5 tw:mb-1 tw:py-px tw:px-1.5 tw:rounded tw:bg-paper",
  "tw:text-ink tw:[font:.72rem_var(--mono)]",
].join(" ");

/** The AWS operations a call read with, each beside its service's badge. */
function Operations({ reads }: { reads: string[] }) {
  const operations = reads.filter((read) => read.includes(":"));
  if (!operations.length) return null;
  return (
    <>
      <dt>AWS reads</dt>
      <dd>
        {operations.map((operation) => {
          const service = operation.split(":")[0] ?? "";
          return (
            <span key={operation} class={OPERATION} title={serviceLook(service).title}>
              <ServiceBadges codes={[service]} size={12} />
              {operation}
            </span>
          );
        })}
      </dd>
    </>
  );
}

const BEHIND = [
  "aa-ag-behind tw:col-span-full tw:[&>summary]:cursor-pointer tw:[&>summary]:text-muted tw:[&>summary]:w-fit",
  "tw:[&>summary]:hover:text-ink",
].join(" ");

/** How a step was done, folded for whoever wants it: the AWS operations, the tool as called and the data it returned. */
function BehindTheScenes({ call }: { call: AgentCall }) {
  return (
    <details class={BEHIND}>
      <summary>Behind the scenes</summary>
      <dl class="tw:grid tw:grid-cols-[inherit] tw:gap-y-2 tw:m-0 tw:mt-2">
        <dt>Tool</dt>
        <dd>
          <code class="aa-ag-code tw:[font:.74rem_var(--mono)] tw:[overflow-wrap:anywhere]">{call.call}</code>
        </dd>
        <Operations reads={call.reads} />
        {call.result !== null || call.result_cut ? (
          <>
            <dt>Returned</dt>
            <dd>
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
    </details>
  );
}

/** What a step covered, the code it ran and where to look closer, over how it was done. */
function CallDetail({ call }: { call: AgentCall }) {
  return (
    <dl class={DETAIL}>
      {call.covered ? (
        <>
          <dt>Covered</dt>
          <dd>{call.covered}</dd>
        </>
      ) : null}
      {call.code ? (
        <>
          <dt>{call.name === "shell" ? "Command" : "Code"}</dt>
          <dd>
            <pre class="tw:m-0 tw:p-2.5 tw:rounded-lg tw:bg-paper tw:overflow-auto tw:whitespace-pre-wrap tw:[font:.74rem_var(--mono)]">
              <CodeText text={call.code} language={call.name === "shell" ? "shell" : "python"} />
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
      <BehindTheScenes call={call} />
    </dl>
  );
}

/** The tool that opens a guide, whose summary only names it again. */
const GUIDE_TOOL = "read_runbook";

/** What a call found, in a few words: its summary, its error, why it didn't run, or that it waits ('' running). */
function found(call: AgentCall): string {
  if (call.state === "run") return "";
  if (call.state === "ask") return "Waiting for your choice before it reads this.";
  if (call.refused) return `Not run: ${call.refused.replace("_", " ")}.`;
  if (call.error) return call.error;
  return call.name === GUIDE_TOOL ? "" : call.summary;
}

const CALL = [
  "aa-ag-call tw:relative tw:rounded-lg tw:[transition:background-color_.25s] tw:motion-reduce:[transition:none]",
  "tw:[&.aa-picked]:bg-accent-soft",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.8,.2,1)_both] tw:[.aa-ag-seen_&]:[animation:none]",
].join(" ");
const CALL_HEAD = [
  "aa-ag-call-head tw:grid tw:grid-cols-[18px_minmax(0,1fr)_auto] tw:items-start tw:gap-x-2.5 tw:w-full",
  "tw:py-1.5 tw:px-2 tw:border-0 tw:[background:none] tw:text-left tw:cursor-pointer tw:rounded-lg",
  "tw:[&:is(html_*)]:[font:.9rem/1.45_var(--sans)] tw:[&:is(html_*)]:text-ink tw:hover:bg-paper-2",
  "tw:[.aa-picked_&]:hover:bg-transparent tw:disabled:cursor-default tw:disabled:hover:bg-transparent",
].join(" ");
const SAID = [
  "aa-ag-said tw:block tw:mt-px tw:text-[.84rem] tw:leading-[1.45] tw:text-muted tw:[overflow-wrap:anywhere]",
  "tw:[.aa-ag-call.aa-err_&]:text-bad tw:[.aa-ag-call.aa-ask_&]:text-warn",
].join(" ");
const REF = [
  "aa-ag-ref tw:inline-grid tw:place-items-center tw:min-w-[1.5em] tw:h-[1.5em] tw:px-1 tw:rounded-[4px] tw:bg-paper-2",
  "tw:text-accent-deep tw:[font:500_.66rem/1_var(--mono)] tw:[.aa-live_&]:hidden",
].join(" ");
const MARK = "tw:grid tw:place-items-center tw:w-[18px] tw:h-[1.45em]";

/** How a step is going, at the start of its line: turning, done, failed, not run or waiting. */
function CallMark({ call }: { call: AgentCall }) {
  const marks = {
    run: <span class={SPIN} role="img" aria-label="Running" />,
    ok: <Check size={14} strokeWidth={2.4} class="tw:text-ok" aria-label="Done" />,
    err: <X size={14} strokeWidth={2.4} class="tw:text-bad" aria-label="Failed" />,
    off: <CircleSlash size={13} strokeWidth={2.2} class="tw:text-muted" aria-label="Not run" />,
    ask: <Hand size={13} strokeWidth={2.2} class="tw:text-warn" aria-label="Waiting" />,
  };
  return <span class={MARK}>{marks[call.state]}</span>;
}

/** Whether a call ran to its end, so that its time says something. */
function hasTime(call: AgentCall): boolean {
  return call.state === "ok" || call.state === "err";
}

/**
 * One step: how it's going, what it did, what it found, and on the right the services it read, its time and, once the
 * answer is there, the number the answer cites it by. Picked (a click, or a citation), it opens and scrolls into view.
 */
function CallLine({ call, picked, onPick }: { call: AgentCall; picked: boolean; onPick: (ref: number) => void }) {
  const said = found(call);
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (picked) line.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [picked]);
  return (
    <li
      ref={line}
      class={`${CALL} aa-${call.state}${picked ? " aa-picked" : ""}`}
      id={call.ref ? refAnchor(call.ref) : undefined}
    >
      <button
        type="button"
        class={CALL_HEAD}
        aria-expanded={picked}
        onClick={() => onPick(picked ? 0 : call.ref)}
        disabled={!call.ref}
        title={call.ref ? "What it read and found" : undefined}
      >
        <CallMark call={call} />
        <span class="tw:min-w-0">
          <span class="aa-ag-words">{sentence(call.words)}</span>
          {said ? <span class={SAID}>{said}</span> : null}
        </span>
        <span class="tw:inline-flex tw:items-center tw:gap-2 tw:h-[1.45em]">
          <ServiceBadges codes={call.services} size={15} />
          {hasTime(call) ? (
            <span class="tw:text-muted tw:text-[.76rem] tw:[font-variant-numeric:tabular-nums]">
              {seconds(call.seconds)}
            </span>
          ) : null}
          {call.ref ? <span class={REF}>{call.ref}</span> : null}
        </span>
      </button>
      {picked ? (
        <div class="tw:pl-[36px] tw:pr-2 tw:pb-1.5">
          <CallDetail call={call} />
        </div>
      ) : null}
    </li>
  );
}

const STEPS = "aa-ag-steps tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-0.5";
const MESSAGE = [
  "aa-ag-thought tw:m-0 tw:px-2 tw:text-[.96rem] tw:leading-[1.6] tw:text-ink tw:max-w-[72ch]",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.8,.2,1)_both] tw:[.aa-ag-seen_&]:[animation:none]",
].join(" ");
const HELPERS =
  "aa-ag-helpers tw:grid tw:items-start tw:gap-3 tw:grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))]";
const HELPER = [
  "aa-ag-helper tw:flex tw:flex-col tw:gap-2 tw:min-w-0 tw:p-3 tw:rounded-xl tw:border tw:border-line tw:bg-surface",
  "tw:[&_.aa-ag-steps_.aa-ag-badges]:hidden tw:[&.aa-run]:border-line-2 tw:[&.aa-picked]:border-accent",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.8,.2,1)_both] tw:[.aa-ag-seen_&]:[animation:none]",
].join(" ");

/** The line a helper's card ends with: what it's doing, else what it reported or why it couldn't. */
function HelperOutcome({ helper }: { helper: Helper }) {
  const { call, steps } = helper;
  if (call.state === "run") return <p class={`tw:m-0 tw:px-2 tw:text-[.84rem] ${SHINE}`}>{helperDoing(steps)}…</p>;
  const reported = call.helper?.conclusion.replace(/\s*\[[\d,\s]+\]/g, "").replace(/\*\*|`/g, "");
  return (
    <p class="aa-ag-reported tw:m-0 tw:px-2 tw:pt-2 tw:border-t tw:border-line tw:text-[.88rem] tw:leading-[1.5]">
      {reported || found(call)}
    </p>
  );
}

/** A helper agent the agent started: what it reads, its task, its own steps as they happen, and what it reported. */
function HelperCard({ helper, picked, onPick }: { helper: Helper; picked: number; onPick: (ref: number) => void }) {
  const { call, steps } = helper;
  const about = call.helper;
  return (
    <section
      class={`${HELPER} aa-${call.state}${picked === call.ref ? " aa-picked" : ""}`}
      id={call.ref ? refAnchor(call.ref) : undefined}
      aria-label={`${about?.title ?? ""} helper`}
    >
      <header class="tw:flex tw:items-center tw:gap-2 tw:px-2 tw:text-[.82rem]">
        <Bot size={15} class="tw:text-accent-deep" aria-hidden="true" />
        <span class="tw:font-semibold">{about?.title} helper</span>
        <ServiceBadges codes={about?.services ?? []} size={15} />
        <span class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.76rem]">
          {hasTime(call) ? seconds(call.seconds) : null}
          <CallMark call={call} />
        </span>
      </header>
      <p
        class="aa-ag-task tw:m-0 tw:px-2 tw:text-[.88rem] tw:leading-[1.5] tw:text-muted tw:line-clamp-3"
        title={about?.task}
      >
        {about?.task}
      </p>
      <CallList calls={steps} picked={picked} onPick={onPick} />
      <HelperOutcome helper={helper} />
    </section>
  );
}

function CallList({ calls, picked, onPick }: { calls: AgentCall[]; picked: number; onPick: (ref: number) => void }) {
  if (!calls.length) return null;
  return (
    <ol class={STEPS}>
      {calls.map((call) => (
        <CallLine key={call.key} call={call} picked={picked > 0 && picked === call.ref} onPick={onPick} />
      ))}
    </ol>
  );
}

/** The work itself, in the order it happened: what the agent said, its steps, and its helpers side by side. */
function Steps({ items, picked, onPick }: { items: WorkItem[]; picked: number; onPick: (ref: number) => void }) {
  return (
    <div class="aa-ag-work tw:flex tw:flex-col tw:gap-3">
      {workBlocks(items).map((block, index) => {
        if (block.kind === "message") {
          return (
            <p key={index} class={MESSAGE}>
              {block.text}
            </p>
          );
        }
        if (block.kind === "steps") return <CallList key={index} calls={block.calls} picked={picked} onPick={onPick} />;
        return (
          <div key={index} class={HELPERS}>
            {block.helpers.map((helper) => (
              <HelperCard key={helper.call.key} helper={helper} picked={picked} onPick={onPick} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

const FOLD = [
  "aa-ag-fold tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:gap-y-1 tw:w-fit tw:max-w-full tw:py-1 tw:pl-1.5",
  "tw:pr-2.5 tw:-ml-1.5 tw:rounded-lg tw:border-0 tw:[background:none] tw:cursor-pointer tw:text-left",
  "tw:[&:is(html_*)]:[font:.84rem/1.5_var(--sans)] tw:[&:is(html_*)]:text-muted tw:hover:bg-paper-2",
  "tw:hover:text-ink tw:[&.aa-trouble]:text-warn",
].join(" ");
const CHEVRON = [
  "tw:flex-none tw:[transition:transform_.18s_ease] tw:motion-reduce:[transition:none]",
  "tw:[.aa-open_&]:rotate-90",
].join(" ");
const RAIL =
  "aa-ag-trail-body tw:flex tw:flex-col tw:gap-2.5 tw:mt-1.5 tw:pl-1 tw:border-l-2 tw:border-line tw:ml-[7px]";

/** The services some calls read, by their short names, each beside its badge. */
function ServiceNames({ codes }: { codes: string[] }) {
  return (
    <span class="tw:inline-flex tw:flex-wrap tw:items-center tw:gap-x-2.5 tw:gap-y-1">
      {codes.map((code) => (
        <span key={code} class="tw:inline-flex tw:items-center tw:gap-1">
          <ServiceBadges codes={[code]} size={15} />
          <span class="tw:text-[.8rem]">{serviceLook(code).title.replace(/^(AWS|Amazon) /, "")}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * The work on a question. `live` while the agent works: open, with no fold. Otherwise folded under its line unless
 * `trouble` (something went wrong, so the work is worth seeing) or the call `picked` is in it.
 */
export function Trail({
  items,
  plan,
  took,
  live = false,
  trouble = false,
  picked,
  onPick,
  children,
}: {
  items: WorkItem[];
  plan: PlanStep[];
  /** What else to show under the steps once they're unfolded. */
  children?: ComponentChildren;
  /** How long the work took, in seconds. */
  took: number;
  live?: boolean;
  trouble?: boolean;
  picked: number;
  onPick: (ref: number) => void;
}) {
  const calls = items.flatMap((item) => (item.kind === "call" ? [item.call] : []));
  const holdsPicked = picked > 0 && calls.some((call) => call.ref === picked);
  const [isOpen, setOpen] = useState(trouble);
  useEffect(() => {
    if (holdsPicked) setOpen(true);
  }, [holdsPicked, picked]);

  const body = (
    <>
      <Plan plan={plan} live={live} />
      {items.length ? <Steps items={items} picked={picked} onPick={onPick} /> : null}
    </>
  );
  if (live) {
    if (!items.length && !plan.length) return null;
    return <section class="aa-ag-trail aa-live tw:flex tw:flex-col tw:gap-2.5">{body}</section>;
  }
  if (!items.length && !plan.length) return null;
  const services = servicesOf(calls);
  return (
    <section class={`aa-ag-trail aa-ag-seen${isOpen ? " aa-open" : ""}`}>
      <button
        type="button"
        class={`${FOLD}${trouble ? " aa-trouble" : ""}`}
        aria-expanded={isOpen}
        onClick={() => setOpen((now) => !now)}
      >
        <ChevronRight size={14} class={CHEVRON} aria-hidden="true" />
        <span>{workedLine(calls, took)}</span>
        {services.length ? <ServiceNames codes={services} /> : null}
      </button>
      {isOpen ? <div class={RAIL}>{body}</div> : null}
      {isOpen ? children : null}
    </section>
  );
}

/**
 * The agent's work on a question, drawn in the conversation the way the notebook's chat window draws it: its plan as
 * a short checklist, its thoughts between the calls, and each tool call as code (`function_errors('etl')`) with the
 * badges of the AWS services it reads, a comment saying what it did, a tick and its time, and what it found on the
 * line under it. A call opens in place to the rest: what it covered, the AWS operations it read with, the commands to
 * look closer and the data it handed the model. While the agent works the trail is open and fills in; once it has
 * answered, it folds into one line (how long, how many calls, the services), open again with a click or when a
 * citation in the answer points into it.
 */

import { ArrowUpRight, Check, ChevronRight, CircleSlash, Hand, X } from "lucide-preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import type { AgentCall, NextCall, PlanStep } from "../../api/agent";
import { JsonTree } from "../../blocks/JsonTree";
import {
  callParts,
  planProgress,
  refAnchor,
  seconds,
  serviceLook,
  servicesOf,
  type WorkItem,
  workedLine,
} from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { SPIN } from "../look";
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

/** A call as written, in the colours the page's code has. */
function CallCode({ call }: { call: string }) {
  return (
    <code class="aa-ag-code aa-code-lines tw:[font:inherit] tw:[overflow-wrap:anywhere]">
      {callParts(call).map((part, index) =>
        part.kind ? (
          <span key={index} class={`tok-${part.kind}`}>
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </code>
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

/** What a call covered, read with, offers next and handed the model. */
function CallDetail({ call }: { call: AgentCall }) {
  return (
    <dl class={DETAIL}>
      {call.covered ? (
        <>
          <dt>Covered</dt>
          <dd>{call.covered}</dd>
        </>
      ) : null}
      <Operations reads={call.reads} />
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
  );
}

/** What a call found, in a few words: its summary, its error, why it didn't run, or that it waits ('' running). */
function found(call: AgentCall): string {
  if (call.state === "run") return "";
  if (call.state === "ask") return "Waiting for your choice before it reads this.";
  if (call.refused) return `Not run: ${call.refused.replace("_", " ")}.`;
  return call.error ?? call.summary;
}

const CALL = [
  "aa-ag-call tw:relative tw:rounded-lg tw:[transition:background-color_.25s] tw:motion-reduce:[transition:none]",
  "tw:[&.aa-picked]:bg-accent-soft tw:[&.aa-within]:ml-6",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.8,.2,1)_both] tw:[.aa-ag-seen_&]:[animation:none]",
].join(" ");
const CALL_HEAD = [
  "aa-ag-call-head tw:grid tw:grid-cols-[28px_54px_minmax(0,1fr)_auto] tw:items-baseline tw:gap-x-2 tw:w-full",
  "tw:py-1 tw:px-1.5 tw:border-0 tw:[background:none] tw:text-left tw:cursor-pointer tw:rounded-lg",
  "tw:[&:is(html_*)]:[font:.84rem/1.55_var(--mono)] tw:[&:is(html_*)]:text-ink tw:hover:bg-paper-2",
  "tw:[.aa-picked_&]:hover:bg-transparent tw:disabled:cursor-default tw:disabled:hover:bg-transparent",
].join(" ");
const REF = [
  "aa-ag-ref tw:text-muted tw:text-[.76rem] tw:[.aa-picked_&]:text-accent-deep tw:[.aa-err_&]:text-bad",
  "tw:[.aa-ask_&]:text-warn",
].join(" ");
const SAID = [
  "aa-ag-said tw:m-0 tw:pl-[var(--ag-in,104px)] tw:pr-2 tw:pb-1 tw:relative tw:text-[.8rem] tw:leading-[1.5] tw:text-muted",
  "tw:[font-family:var(--mono)] tw:[overflow-wrap:anywhere] tw:[.aa-err_&]:text-bad",
  "tw:before:content-['└'] tw:before:absolute tw:before:left-[calc(var(--ag-in,104px)_-_18px)] tw:before:text-line-2",
].join(" ");

/** The badges a call's line has room for beside its number; what it opens to names every read. */
const BADGES_MOST = 3;

/** How a call went, on the right of its line: a tick and its time, its state while it has no time. */
function CallState({ call }: { call: AgentCall }) {
  const time = <span class="tw:text-muted tw:text-[.74rem]">{seconds(call.seconds)}</span>;
  if (call.state === "run") return <span class={`${SPIN} tw:self-center`} role="img" aria-label="Running" />;
  if (call.state === "err") {
    return (
      <span class="tw:inline-flex tw:items-center tw:gap-1 tw:text-bad">
        <X size={13} strokeWidth={2.6} aria-label="Failed" />
        {time}
      </span>
    );
  }
  if (call.state === "ask") return <Hand size={13} strokeWidth={2.2} class="tw:text-warn" aria-label="Waiting" />;
  if (call.state === "off")
    return <CircleSlash size={13} strokeWidth={2.2} class="tw:text-muted" aria-label="Not run" />;
  return (
    <span class="tw:inline-flex tw:items-center tw:gap-1 tw:text-ok">
      <Check size={13} strokeWidth={2.6} aria-label="Done" />
      {time}
    </span>
  );
}

/**
 * One tool call: its number, badges, the call as written and what it did, how it went, what it found. Picked (a click,
 * or a citation), it opens to the rest and scrolls into view.
 */
function CallLine({ call, picked, onPick }: { call: AgentCall; picked: boolean; onPick: (ref: number) => void }) {
  const said = found(call);
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (picked) line.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [picked]);
  const classes = [CALL, `aa-${call.state}`, picked ? "aa-picked" : "", call.within ? "aa-within" : ""];
  return (
    <li ref={line} class={classes.join(" ")} id={call.ref ? refAnchor(call.ref) : undefined}>
      <button
        type="button"
        class={CALL_HEAD}
        aria-expanded={picked}
        onClick={() => onPick(picked ? 0 : call.ref)}
        disabled={!call.ref}
        title={call.ref ? "What it read and returned" : undefined}
      >
        <span class={REF}>{call.ref ? `[${call.ref}]` : ""}</span>
        <span class="tw:flex tw:justify-end tw:self-center">
          <ServiceBadges codes={call.services.slice(0, BADGES_MOST)} size={16} />
        </span>
        <span class="tw:min-w-0">
          <CallCode call={call.call} />
          <span class="aa-ag-words tw:text-[var(--code-comment)] tw:italic"> # {call.words}</span>
        </span>
        <CallState call={call} />
      </button>
      {said ? <p class={SAID}>{said}</p> : null}
      {picked ? (
        <div class="tw:pl-[var(--ag-in,104px)] tw:pr-1.5">
          <CallDetail call={call} />
        </div>
      ) : null}
    </li>
  );
}

const THOUGHT = [
  "aa-ag-thought tw:relative tw:m-0 tw:py-1 tw:pl-[36px] tw:pr-2 tw:text-[.9rem] tw:leading-[1.5] tw:text-muted",
  "tw:before:content-[''] tw:before:absolute tw:before:left-[14px] tw:before:top-[.7em] tw:before:w-[6px]",
  "tw:before:h-[6px] tw:before:rounded-full tw:before:bg-line-2",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.8,.2,1)_both] tw:[.aa-ag-seen_&]:[animation:none]",
].join(" ");

/** The steps themselves: thoughts and calls in the order they happened. */
function Steps({ items, picked, onPick }: { items: WorkItem[]; picked: number; onPick: (ref: number) => void }) {
  return (
    <ol class="aa-ag-steps tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-0.5">
      {items.map((item, index) =>
        item.kind === "thinking" ? (
          <li key={`t${index}`} class={THOUGHT}>
            {item.text}
          </li>
        ) : (
          <CallLine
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
}: {
  items: WorkItem[];
  plan: PlanStep[];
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
    </section>
  );
}

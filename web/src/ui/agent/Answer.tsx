/**
 * A question and its answer, once the agent has answered: the question, then the answer in a card (its markdown,
 * each [n] a chip that opens the tool call it cites), the charts it drew, the pages it designed (PageFrame), what it found that needs the user (each with
 * the tool calls it comes from and a button opening the command that shows more), the numbers (tool calls, AWS reads,
 * tokens, cost, time), the commands worth running next, and the work behind it folded into one line under the plan.
 * A question that paused before a big read shows the choice instead: Go, Smaller or Skip.
 */

import { ArrowUpRight, ChevronRight, Hand, Info, Sparkles, TriangleAlert } from "lucide-preact";
import { useMemo } from "preact/hooks";
import type { AgentCall, AgentFinding, AgentTurn } from "../../api/agent";
import { CopyButton, Prose } from "../../blocks/actions";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { distinctServices, markRefs, money, numberCards, stepsLine, troubleOf } from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { openInNewTab } from "../../state";
import { PageFrame } from "./PageFrame";
import { AgentMark, ServiceBadges } from "./parts";
import { LookCloser, Plan, Steps } from "./Work";

const COMMAND_MARK = [
  "aa-ag-command-mark tw:inline-flex tw:items-center tw:gap-1 tw:mr-2 tw:py-[1px] tw:px-1.5 tw:rounded-md",
  "tw:bg-accent-soft tw:text-accent-deep tw:text-[.72rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.06em]",
  "tw:[vertical-align:.1em]",
].join(" ");

/** The mark before a question that was a command: it was asked the way the command words it. */
function CommandMark() {
  return (
    <span class={COMMAND_MARK} title="A ready-made command: asked the way it's written for the agent">
      <Sparkles size={11} aria-hidden="true" /> Command
    </span>
  );
}

export const QUESTION = [
  "aa-ag-question tw:self-end tw:max-w-[min(78%,720px)] tw:m-0 tw:py-3 tw:px-4.5 tw:bg-ink tw:text-page",
  "tw:[border-radius:20px_20px_6px_20px] tw:text-[1.02rem] tw:leading-[1.5] tw:whitespace-pre-wrap",
  "tw:[overflow-wrap:anywhere] tw:[animation:aa-rise_.35s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const CARD = [
  "aa-ag-answer tw:relative tw:flex tw:flex-col tw:gap-5 tw:py-5.5 tw:px-6 tw:border tw:border-line",
  "tw:[border-radius:6px_22px_22px_22px] tw:bg-surface tw:min-w-0",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.04),0_18px_40px_-28px_rgba(43,38,34,.35)]",
  "tw:[animation:aa-rise_.45s_ease_both] tw:motion-reduce:[animation:none]",
  "tw:[&_.aa-md]:text-[1rem] tw:[&_.aa-md]:leading-[1.7]",
].join(" ");
const CITE = [
  "aa-ag-cite tw:inline-grid tw:place-items-center tw:min-w-[1.35em] tw:h-[1.35em] tw:mx-[2px] tw:px-1",
  "tw:align-[.15em] tw:rounded-[5px] tw:border-0 tw:bg-accent-soft tw:text-accent-deep tw:cursor-pointer",
  "tw:[&:is(html_*)]:[font:600_.68rem/1_var(--mono)] tw:hover:bg-accent tw:hover:text-surface",
  "tw:[transition:background-color_.12s,color_.12s]",
].join(" ");
const SECTION_LABEL = "tw:m-0 tw:text-[.74rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.12em] tw:text-muted";
const FINDING = [
  "aa-ag-finding tw:flex tw:gap-3 tw:p-3.5 tw:border tw:rounded-xl",
  "tw:[&.aa-warn]:bg-warn-soft tw:[&.aa-warn]:border-warn-ring tw:[&.aa-info]:bg-paper tw:[&.aa-info]:border-line",
].join(" ");
const OPEN = [
  "aa-ag-open tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1 tw:px-2.5 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:cursor-pointer tw:text-ink tw:hover:border-accent tw:[&:is(html_*)]:[font:.8rem_var(--mono)]",
].join(" ");
const NUMBER = [
  "aa-ag-number tw:flex tw:flex-col tw:gap-0.5 tw:py-2 tw:px-3 tw:rounded-xl tw:bg-paper tw:min-w-[96px]",
  "tw:[&_b]:text-[1rem] tw:[&_b]:font-semibold tw:[&_b]:[font-variant-numeric:tabular-nums]",
  "tw:[&.aa-warn_b]:text-warn tw:[&.aa-bad_b]:text-bad",
].join(" ");
const TROUBLE =
  "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-xl tw:border-l-3 tw:border-l-warn tw:bg-warn-soft tw:text-[.9rem]";
const WORK = [
  "aa-ag-work tw:border tw:border-line tw:rounded-2xl tw:bg-paper",
  "tw:[&_>_summary]:list-none tw:[&_>_summary::-webkit-details-marker]:hidden",
].join(" ");

/** Scrolls to the call a citation names, opens it and lights it up for a moment. */
export function showRef(ref: number, light: (ref: number) => void) {
  const line = document.getElementById(`aa-ag-ref-${ref}`) as HTMLDetailsElement | null;
  if (!line) return;
  const work = line.closest<HTMLDetailsElement>(".aa-ag-work");
  if (work) work.open = true;
  line.open = true;
  line.scrollIntoView({ behavior: "smooth", block: "center" });
  light(ref);
}

function Cites({ text, calls, light }: { text: string; calls: Map<number, AgentCall>; light: (ref: number) => void }) {
  return (
    <>
      {markRefs(text).map((ref) => {
        const call = calls.get(ref);
        return (
          <button
            key={ref}
            type="button"
            class={CITE}
            title={call ? `${call.words}: ${call.summary || call.call}` : `Tool call ${ref}`}
            onClick={() => showRef(ref, light)}
          >
            {ref}
          </button>
        );
      })}
    </>
  );
}

function Finding({
  finding,
  calls,
  light,
}: {
  finding: AgentFinding;
  calls: Map<number, AgentCall>;
  light: (ref: number) => void;
}) {
  const level = finding.level === "warn" ? "warn" : "info";
  const link = finding.link;
  return (
    <li class={`${FINDING} aa-${level}`}>
      <span class={`tw:flex-none tw:mt-0.5 ${level === "warn" ? "tw:text-warn" : "tw:text-muted"}`}>
        {level === "warn" ? <TriangleAlert size={17} aria-label="Warning" /> : <Info size={17} aria-label="Note" />}
      </span>
      <div class="tw:flex tw:flex-col tw:gap-1.5 tw:min-w-0">
        <p class="tw:m-0 tw:font-semibold tw:text-[.95rem] tw:leading-[1.45]">
          <Prose parts={finding.headline} />
        </p>
        {finding.points.length ? (
          <ul class="tw:m-0 tw:pl-4.5 tw:text-[.9rem] tw:leading-[1.55] tw:opacity-[.9]">
            {finding.points.map((point, index) => (
              <li key={index}>
                <Prose parts={point} />
              </li>
            ))}
          </ul>
        ) : null}
        {link || finding.evidence.length ? (
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-1">
            {link ? (
              <button
                type="button"
                class={OPEN}
                title={`${finding.call}: opens in a new tab`}
                onClick={() => openInNewTab(openRoute(link.service, link.command, link.args))}
              >
                {link.command}
                <span class="tw:[font-family:var(--sans)] tw:text-muted">
                  {finding.shows ? `· ${finding.shows}` : ""}
                </span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            ) : null}
            {finding.evidence.length ? (
              <span class="tw:inline-flex tw:items-center tw:gap-1 tw:text-muted tw:text-[.78rem]">
                from
                <Cites text={finding.evidence.join(",")} calls={calls} light={light} />
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** The work behind an answer, folded to one line: how many steps, across which services, in how long. */
function FoldedWork({ turn, lit }: { turn: AgentTurn; lit: number }) {
  const items = turn.calls.map((call) => ({ kind: "call" as const, call }));
  const services = distinctServices(turn.calls.flatMap((call) => call.services));
  if (!items.length && !turn.plan.length) return null;
  const hasTrouble = turn.calls.some((call) => call.error);
  return (
    <details class={WORK} open={hasTrouble}>
      <summary class="tw:flex tw:items-center tw:gap-2.5 tw:py-2.5 tw:px-4 tw:cursor-pointer tw:text-[.88rem] tw:text-muted">
        <ChevronRight
          class="tw:[[open]_>_summary_&]:rotate-90 tw:[transition:transform_.15s]"
          size={15}
          aria-hidden="true"
        />
        <span class="tw:text-ink tw:font-medium">How it worked it out</span>
        <span>{stepsLine(turn.calls, turn.numbers.seconds)}</span>
        <span class="tw:ml-auto">
          <ServiceBadges codes={services} size={16} />
        </span>
      </summary>
      <div class="tw:flex tw:flex-col tw:gap-4 tw:pt-1 tw:pb-4 tw:px-4">
        <Plan plan={turn.plan} live={false} />
        <Steps items={items} lit={lit} />
      </div>
    </details>
  );
}

/** The choice a paused question waits on, with its three buttons. */
export function Waiting({
  call,
  onChoose,
}: {
  call: AgentCall;
  onChoose: (choice: "go" | "smaller" | "skip") => void;
}) {
  const read = call.waiting;
  if (!read) return null;
  const isLimit = Boolean(read.limit);
  return (
    <section
      class="aa-ag-waiting tw:flex tw:flex-col tw:gap-3 tw:p-5 tw:border tw:border-warn-ring tw:bg-warn-soft tw:rounded-2xl tw:[animation:aa-rise_.35s_ease_both]"
      aria-label="Waiting for your choice"
    >
      <p class="tw:m-0 tw:flex tw:items-center tw:gap-2 tw:font-semibold tw:text-warn">
        <Hand size={17} aria-hidden="true" />
        {isLimit ? "It reached a limit of its budget" : "Before a big read, it asks you"}
      </p>
      <p class="tw:m-0 tw:text-[.95rem] tw:leading-[1.55]">{read.what}</p>
      <code class="tw:text-muted tw:text-[.8rem]">{call.call}</code>
      <div class="tw:flex tw:flex-wrap tw:gap-2.5">
        <button
          type="button"
          class="aa-ag-choice tw:py-2 tw:px-4 tw:rounded-xl tw:border-0 tw:bg-accent tw:text-surface tw:cursor-pointer tw:font-medium"
          onClick={() => onChoose("go")}
        >
          {isLimit ? "Raise it and go on" : "Go"}
          <span class="tw:block tw:text-[.76rem] tw:font-normal tw:opacity-85">
            {read.go}
            {read.cost ? ` · ≈ ${money(read.cost)}` : ""}
          </span>
        </button>
        {read.smaller ? (
          <button
            type="button"
            class="aa-ag-choice tw:py-2 tw:px-4 tw:rounded-xl tw:border tw:border-line-2 tw:bg-surface tw:cursor-pointer tw:text-ink tw:font-medium"
            onClick={() => onChoose("smaller")}
          >
            {isLimit ? "Answer now" : "Smaller"}
            <span class="tw:block tw:text-[.76rem] tw:font-normal tw:text-muted">{read.smaller}</span>
          </button>
        ) : null}
        <button
          type="button"
          class="aa-ag-choice tw:py-2 tw:px-4 tw:rounded-xl tw:border tw:border-line-2 tw:bg-surface tw:cursor-pointer tw:text-ink tw:font-medium"
          onClick={() => onChoose("skip")}
        >
          Skip
          <span class="tw:block tw:text-[.76rem] tw:font-normal tw:text-muted">answer without it</span>
        </button>
      </div>
      <p class="tw:m-0 tw:text-muted tw:text-[.8rem]">
        The agent only reads, whichever you pick: this is about time and cost.
      </p>
    </section>
  );
}

/** A question and its answer. `calls` holds every call of the conversation by ref, for the citations. */
export function Answered({
  turn,
  calls,
  lit,
  light,
  onChoose,
  busy,
  fresh = false,
}: {
  turn: AgentTurn;
  calls: Map<number, AgentCall>;
  lit: number;
  light: (ref: number) => void;
  onChoose: (choice: "go" | "smaller" | "skip") => void;
  busy: boolean;
  /** Whether it was answered while the page was open: its paragraphs then come in one after another. */
  fresh?: boolean;
}) {
  const drawMark = useMemo(() => (text: string) => <Cites text={text} calls={calls} light={light} />, [calls, light]);
  const trouble = troubleOf(turn);
  const waiting = turn.waiting[0];
  const agentFindings = turn.findings.filter((finding) => finding.from_agent);
  const howFindings = turn.findings.filter((finding) => !finding.from_agent);
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-3.5">
      <p class={`${QUESTION}${fresh ? "" : " tw:[animation:none]"}${turn.command ? " aa-ag-asked-command" : ""}`}>
        {turn.command ? <CommandMark /> : null}
        {turn.question}
      </p>
      {waiting && !busy ? (
        <>
          <Plan plan={turn.plan} live={false} />
          <Waiting call={waiting} onChoose={onChoose} />
        </>
      ) : null}
      {waiting ? null : (
        <div class={`${CARD}${fresh ? "" : " aa-seen"}`}>
          <header class="tw:flex tw:items-center tw:gap-3">
            <AgentMark size={30} />
            <span class="tw:flex tw:flex-col tw:leading-[1.25]">
              <span class="tw:font-semibold">Answer</span>
              <span class="tw:text-muted tw:text-[.78rem]">
                {turn.model || "the model"}
                {turn.rechecked ? " · checked and corrected once" : ""}
                {turn.runbooks.length ? ` · followed ${turn.runbooks.join(", ")}` : ""}
              </span>
            </span>
            {turn.text ? (
              <span class="tw:ml-auto">
                <CopyButton text={turn.text} />
              </span>
            ) : null}
          </header>
          {trouble ? <p class={TROUBLE}>{trouble}</p> : null}
          {turn.answer.length ? (
            <MarkContext.Provider value={drawMark}>
              <Markdown nodes={turn.answer} />
            </MarkContext.Provider>
          ) : (
            <p class="tw:m-0 tw:text-muted">It stopped before it wrote an answer: what it read is below.</p>
          )}
          {turn.charts.length ? (
            <div class="aa-ag-charts tw:grid tw:gap-3 tw:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
              {turn.charts.map((chart) => (
                <figure key={chart.title} class="tw:m-0 tw:p-3 tw:rounded-xl tw:border tw:border-line tw:bg-surface">
                  <img src={chart.src} alt={chart.title} class="tw:w-full tw:h-auto" />
                  <figcaption class="tw:mt-1.5 tw:text-muted tw:text-[.8rem]">{chart.title}</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          {turn.pages?.length ? (
            <div class="aa-ag-pages tw:flex tw:flex-col tw:gap-3">
              {turn.pages.map((page) => (
                <PageFrame key={page.id} page={page} />
              ))}
            </div>
          ) : null}
          {agentFindings.length ? (
            <section class="tw:flex tw:flex-col tw:gap-2.5">
              <p class={SECTION_LABEL}>What needs you</p>
              <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-2">
                {agentFindings.map((finding) => (
                  <Finding key={finding.message} finding={finding} calls={calls} light={light} />
                ))}
              </ul>
            </section>
          ) : null}
          {howFindings.length ? (
            <section class="tw:flex tw:flex-col tw:gap-2.5">
              <p class={SECTION_LABEL}>About this answer</p>
              <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-2">
                {howFindings.map((finding) => (
                  <Finding key={finding.message} finding={finding} calls={calls} light={light} />
                ))}
              </ul>
            </section>
          ) : null}
          <div class="aa-ag-numbers tw:flex tw:flex-wrap tw:gap-2">
            {numberCards(turn.numbers).map((card) => (
              <span key={card.label} class={`${NUMBER}${card.tone ? ` aa-${card.tone}` : ""}`}>
                <span class="tw:text-muted tw:text-[.72rem]">{card.label}</span>
                <b>{card.value}</b>
              </span>
            ))}
          </div>
          {turn.next.length ? (
            <section class="tw:flex tw:flex-col tw:gap-2">
              <p class={SECTION_LABEL}>Look closer</p>
              <div>
                {turn.next.map((next) => (
                  <LookCloser key={next.call} next={next} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
      <FoldedWork turn={turn} lit={lit} />
    </article>
  );
}

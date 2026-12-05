/**
 * A question and its answer, read like a short memo: the question as a heading, the answer's markdown (each [n] a
 * small number that opens the source it cites in the Sources column), the charts it drew, the pages it designed
 * (PageFrame), then what to do (the agent's findings as a numbered list, each with the command that shows more and
 * the sources it rests on), notes about how the answer was reached, the commands worth a closer look, and one quiet line of what it took. A question
 * that paused before a big read shows the choice instead: Go, Smaller or Skip.
 */

import { ArrowUpRight, Hand } from "lucide-preact";
import type { JSX } from "preact";
import { useContext, useMemo } from "preact/hooks";
import type { AgentCall, AgentFinding, AgentTurn, NextCall } from "../../api/agent";
import { CopyButton, Prose } from "../../blocks/actions";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { markRefs, money, numbersLine, troubleOf } from "../../lib/agent";
import { openRoute } from "../../lib/pages";
import { OpenLink } from "./opening";
import { PageFrame } from "./PageFrame";
import { LookCloser, Plan } from "./Work";

const ASKED = "tw:m-0 tw:text-[.8rem] tw:text-muted";
const COMMAND_MARK = "aa-ag-command-mark tw:text-accent-deep tw:font-medium";
export const QUESTION = [
  "aa-ag-question tw:m-0 tw:text-ink tw:text-[1.35rem] tw:font-semibold tw:leading-[1.3] tw:[letter-spacing:-.005em]",
  "tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");
const ANSWER = [
  "aa-ag-answer tw:min-w-0 tw:[&_.aa-md]:text-[1.02rem] tw:[&_.aa-md]:leading-[1.7]",
  "tw:[&_.aa-md-table_table]:w-full tw:[&_.aa-md-table_table]:text-[.92rem] tw:[&_.aa-md-table]:my-3",
  "tw:[&_.aa-md-table_:is(th,td)]:border-x-0 tw:[&_.aa-md-table_:is(th,td)]:border-t-0",
  "tw:[&_.aa-md-table_:is(th,td)]:py-2 tw:[&_.aa-md-table_:is(th,td)]:pl-0 tw:[&_.aa-md-table_:is(th,td)]:pr-6",
  "tw:[&_.aa-md-table_th]:bg-transparent tw:[&_.aa-md-table_th]:font-medium tw:[&_.aa-md-table_th]:text-muted",
  "tw:[&_.aa-md-table_th]:text-[.8rem] tw:[&_.aa-md-table_th]:border-line-2",
].join(" ");
const CITE = [
  "aa-ag-cite tw:inline tw:p-0 tw:mx-[1px] tw:border-0 tw:[background:none] tw:cursor-pointer tw:align-super",
  "tw:text-accent-deep tw:[&:is(html_*)]:[font:500_.68rem/1_var(--mono)] tw:hover:underline",
  "tw:[&.aa-picked]:text-surface tw:[&.aa-picked]:bg-accent tw:[&.aa-picked]:rounded-[3px] tw:[&.aa-picked]:px-[3px]",
].join(" ");
const HEADING = "tw:m-0 tw:mt-8 tw:mb-2 tw:text-[.95rem] tw:font-semibold";
const FIX = [
  "aa-ag-finding tw:grid tw:grid-cols-[26px_minmax(0,1fr)_auto] tw:gap-x-2.5 tw:gap-y-1 tw:py-3",
  "tw:border-t tw:border-line tw:last:border-b",
].join(" ");
const OPEN = [
  "aa-ag-open tw:inline-flex tw:items-center tw:gap-1 tw:self-start tw:p-0 tw:border-0 tw:[background:none]",
  "tw:cursor-pointer tw:whitespace-nowrap tw:text-accent-deep tw:text-[.85rem] tw:[&:is(html_*)]:[font-family:inherit]",
  "tw:hover:underline tw:underline-offset-[3px]",
].join(" ");
const TONE = { "": "", warn: "tw:text-warn", bad: "tw:text-bad" } as const;
const TROUBLE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-lg tw:bg-warn-soft tw:text-[.9rem]";

/** The [n] numbers a sentence cites, each opening its source. */
function Cites({
  text,
  calls,
  picked,
  onCite,
}: {
  text: string;
  calls: Map<number, AgentCall>;
  picked: number;
  onCite: (ref: number) => void;
}) {
  return (
    <>
      {markRefs(text).map((ref) => {
        const call = calls.get(ref);
        return (
          <button
            key={ref}
            type="button"
            class={`${CITE}${ref === picked ? " aa-picked" : ""}`}
            title={call ? `${call.words}: ${call.summary || call.call}` : `Source ${ref}`}
            aria-label={`Source ${ref}`}
            onClick={() => onCite(ref)}
          >
            {ref}
          </button>
        );
      })}
    </>
  );
}

/** One thing to do: its number, its headline, the command that shows more, its points and its sources. */
function Fix({
  finding,
  number,
  cites,
}: {
  finding: AgentFinding;
  number: number;
  cites: (text: string) => JSX.Element;
}) {
  const link = finding.link;
  const open = useContext(OpenLink);
  return (
    <li class={`${FIX} aa-${finding.level === "warn" ? "warn" : "info"}`}>
      <span class="tw:pt-px tw:[font:.82rem_var(--mono)] tw:text-muted">{number}</span>
      <p class="tw:m-0 tw:font-medium tw:text-[.96rem] tw:leading-[1.45]">
        <Prose parts={finding.headline} />
        {finding.evidence.length ? cites(finding.evidence.join(",")) : null}
      </p>
      {link ? (
        <button
          type="button"
          class={OPEN}
          title={finding.call}
          onClick={() => open(openRoute(link.service, link.command, link.args))}
        >
          {finding.shows ? `Open ${finding.shows.replace(/^its /, "")}` : `Open ${link.command}`}
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
      {finding.points.length ? (
        <div class="tw:col-start-2 tw:col-end-4 tw:text-muted tw:text-[.9rem] tw:leading-[1.55]">
          {finding.points.map((point, index) => (
            <p key={index} class="tw:m-0">
              <Prose parts={point} />
            </p>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** Notes on how the answer was reached (a fact no tool gave, a read that was cut short), quieter than the fixes. */
function Notes({ findings }: { findings: AgentFinding[] }) {
  if (!findings.length) return null;
  return (
    <section class="aa-ag-notes">
      <h3 class={HEADING}>About this answer</h3>
      <ul class="tw:m-0 tw:pl-4.5 tw:flex tw:flex-col tw:gap-1 tw:text-[.88rem] tw:leading-[1.55]">
        {findings.map((finding) => (
          <li key={finding.message} class={finding.level === "warn" ? "tw:text-ink" : "tw:text-muted"}>
            <Prose parts={finding.headline} />
            {finding.points.length ? (
              <span class="tw:text-muted">
                {" "}
                {finding.points.map((point, index) => (
                  <Prose key={index} parts={point} />
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The commands worth a closer look that no fix already opens. */
function closerLooks(next: NextCall[], fixes: AgentFinding[]): NextCall[] {
  const opened = new Set(fixes.map((finding) => finding.call));
  return next.filter((each) => !opened.has(each.call));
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
  const choice = "aa-ag-choice tw:py-2 tw:px-4 tw:rounded-lg tw:cursor-pointer tw:font-medium tw:text-left";
  return (
    <section
      class="aa-ag-waiting tw:flex tw:flex-col tw:gap-3 tw:p-5 tw:rounded-xl tw:bg-warn-soft"
      aria-label="Waiting for your choice"
    >
      <p class="tw:m-0 tw:flex tw:items-center tw:gap-2 tw:font-semibold">
        <Hand size={16} class="tw:text-warn" aria-hidden="true" />
        {isLimit ? "It reached a limit of its budget" : "Before a big read, it asks you"}
      </p>
      <p class="tw:m-0 tw:text-[.95rem] tw:leading-[1.55]">{read.what}</p>
      <code class="tw:text-muted tw:text-[.8rem]">{call.call}</code>
      <div class="tw:flex tw:flex-wrap tw:gap-2.5">
        <button
          type="button"
          class={`${choice} tw:border-0 tw:bg-accent tw:text-surface`}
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
            class={`${choice} tw:border tw:border-line-2 tw:bg-surface tw:text-ink`}
            onClick={() => onChoose("smaller")}
          >
            {isLimit ? "Answer now" : "Smaller"}
            <span class="tw:block tw:text-[.76rem] tw:font-normal tw:text-muted">{read.smaller}</span>
          </button>
        ) : null}
        <button
          type="button"
          class={`${choice} tw:border tw:border-line-2 tw:bg-surface tw:text-ink`}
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

/** The question, as a heading under what it was asked as, and what the page showed when it came from one. */
export function Asked({ question, command, focus = [] }: { question: string; command: string; focus?: string[] }) {
  return (
    <header class="tw:flex tw:flex-col tw:gap-1">
      <p class={ASKED}>
        {command ? <span class={COMMAND_MARK}>Ran a ready-made check</span> : "You asked"}
        {focus.length ? <span class="aa-ag-asked-about"> · looking at {focus.join(" · ")}</span> : null}
      </p>
      <h2 class={`${QUESTION}${command ? " aa-ag-asked-command" : ""}`}>{question}</h2>
    </header>
  );
}

/** A question and its answer. `calls` holds every call of the conversation by ref, for the citations. */
export function Answered({
  turn,
  calls,
  picked,
  onCite,
  onSources,
  onChoose,
  busy,
  fresh = false,
}: {
  turn: AgentTurn;
  calls: Map<number, AgentCall>;
  /** The source open in the Sources column, 0 for none. */
  picked: number;
  onCite: (ref: number) => void;
  /** Shows this answer's sources in the Sources column. */
  onSources: () => void;
  onChoose: (choice: "go" | "smaller" | "skip") => void;
  busy: boolean;
  /** Whether it was answered while the page was open: its paragraphs then come in one after another. */
  fresh?: boolean;
}) {
  const cites = useMemo(
    () => (text: string) => <Cites text={text} calls={calls} picked={picked} onCite={onCite} />,
    [calls, picked, onCite],
  );
  const trouble = troubleOf(turn);
  const waiting = turn.waiting[0];
  const fixes = turn.findings.filter((finding) => finding.from_agent);
  const notes = turn.findings.filter((finding) => !finding.from_agent);
  const looks = closerLooks(turn.next, fixes);
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-4">
      <Asked question={turn.question} command={turn.command} focus={turn.focus ?? []} />
      {waiting && !busy ? (
        <>
          <Plan plan={turn.plan} live={false} />
          <Waiting call={waiting} onChoose={onChoose} />
        </>
      ) : null}
      {waiting ? null : (
        <div class={`${ANSWER}${fresh ? "" : " aa-seen"}`}>
          {trouble ? <p class={`${TROUBLE} tw:mb-4`}>{trouble}</p> : null}
          {turn.answer.length ? (
            <MarkContext.Provider value={cites}>
              <Markdown nodes={turn.answer} />
            </MarkContext.Provider>
          ) : (
            <p class="tw:m-0 tw:text-muted">It stopped before it wrote an answer: what it read is in Sources.</p>
          )}
          {turn.charts.length ? (
            <div class="aa-ag-charts tw:grid tw:gap-4 tw:mt-4 tw:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
              {turn.charts.map((chart) => (
                <figure key={chart.title} class="tw:m-0">
                  <img src={chart.src} alt={chart.title} class="tw:w-full tw:h-auto" />
                  <figcaption class="tw:mt-1.5 tw:text-muted tw:text-[.8rem]">{chart.title}</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          {turn.pages?.length ? (
            <div class="aa-ag-pages tw:flex tw:flex-col tw:gap-3 tw:mt-6">
              {turn.pages.map((page) => (
                <PageFrame key={page.id} page={page} />
              ))}
            </div>
          ) : null}
          {fixes.length ? (
            <section class="aa-ag-fixes">
              <h3 class={HEADING}>What to do</h3>
              <ol class="tw:m-0 tw:p-0 tw:list-none">
                {fixes.map((finding, index) => (
                  <Fix key={finding.message} finding={finding} number={index + 1} cites={cites} />
                ))}
              </ol>
            </section>
          ) : null}
          <Notes findings={notes} />
          {looks.length ? (
            <p class="aa-ag-next tw:m-0 tw:mt-6 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-4 tw:gap-y-1 tw:text-[.84rem] tw:text-muted">
              <span>Look closer</span>
              {looks.map((next) => (
                <LookCloser key={next.call} next={next} />
              ))}
            </p>
          ) : null}
          <p class="aa-ag-numbers tw:m-0 tw:mt-6 tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:text-[.8rem] tw:text-muted">
            {numbersLine(turn.numbers).map((part, index) => (
              <span key={part.text} class={TONE[part.tone]}>
                {index ? "· " : ""}
                {part.text}
              </span>
            ))}
            {turn.runbooks.length ? <span>· followed {turn.runbooks.join(", ")}</span> : null}
            {turn.rechecked ? <span>· checked and corrected once</span> : null}
            <span class="tw:ml-auto tw:flex tw:items-center tw:gap-3">
              {turn.calls.length ? (
                <button
                  type="button"
                  class="aa-ag-show-sources tw:p-0 tw:border-0 tw:[background:none] tw:cursor-pointer tw:text-muted tw:text-[.8rem] tw:underline tw:decoration-line-2 tw:underline-offset-[3px] tw:hover:text-accent"
                  onClick={onSources}
                >
                  Sources
                </button>
              ) : null}
              {turn.text ? <CopyButton text={turn.text} /> : null}
            </span>
          </p>
        </div>
      )}
    </article>
  );
}

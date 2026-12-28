/**
 * A question and its answer, as a conversation: the question in a bubble on the right, and on the left, beside the
 * agent's mark, what it did (the trail of its words, steps and helpers, folded once it has answered), what an
 * investigation found (investigate/CaseView), the answer's markdown (each [n] a small number that opens the call it cites in the trail), the charts it drew, the pages it
 * made (ArtifactCard, each opening its page), the files it made (FileCard), then what to do (the agent's findings as a numbered list, each with the command that shows more and the calls it rests on), notes
 * about how the answer was reached, the commands worth a closer look, and one quiet line of what it took. A question
 * that paused before a big read shows the choice instead: Go, Smaller or Skip.
 */

import { ArrowUpRight, Hand, RotateCcw } from "lucide-preact";
import type { JSX } from "preact";
import { useContext, useMemo } from "preact/hooks";
import type { AgentCall, AgentFinding, AgentPageInfo, AgentTurn, NextCall } from "../../api/agent";
import { CopyButton, Prose } from "../../blocks/actions";
import { MarkContext, Markdown, type MarkdownLook } from "../../blocks/Markdown";
import { markRefs, money, numbersLine, sentence, trailOf, troubleOf, type WorkItem } from "../../lib/agent";
import { ARTIFACT_COMMAND } from "../../lib/agentCommands";
import type { ArtifactKind } from "../../lib/artifacts";
import { type Mood, moodOfError } from "../../lib/nim";
import { openRoute } from "../../lib/pages";
import { LazyCaseView } from "../investigate/LazyCaseView";
import { GHOST } from "../look";
import { ArtifactCard } from "./ArtifactCard";
import { FileCard } from "./FileCard";
import { MakeArtifact } from "./MakeArtifact";
import { OpenLink } from "./opening";
import { AgentMark } from "./parts";
import { LookCloser, Plan, Trail } from "./Work";

const ASKED = "tw:m-0 tw:text-[.78rem] tw:text-muted tw:text-right";
const COMMAND_MARK = "aa-ag-command-mark tw:text-accent-deep tw:font-medium";
const QUESTION = [
  "aa-ag-question tw:m-0 tw:py-2.5 tw:px-4 tw:rounded-2xl tw:rounded-br-md tw:bg-accent-soft tw:text-ink",
  "tw:text-[1rem] tw:leading-[1.5] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[&.aa-ag-asked-command]:[font:.92rem/1.5_var(--mono)]",
].join(" ");
/** The agent's side of a turn: its mark in a column of its own, then everything it said and did. */
export const REPLY = "aa-ag-reply tw:grid tw:grid-cols-[30px_minmax(0,1fr)] tw:gap-x-3.5 tw:items-start";
const ANSWER = "aa-ag-answer tw:min-w-0 tw:[&_.aa-md]:text-[16px]";
const CITE = [
  "aa-ag-cite tw:inline-grid tw:place-items-center tw:min-w-[1.35em] tw:h-[1.35em] tw:px-[3px] tw:mx-[2px]",
  "tw:rounded-[4px] tw:border-0 tw:bg-paper-2 tw:cursor-pointer tw:align-[.12em] tw:text-accent-deep",
  "tw:[&:is(html_*)]:[font:500_.66rem/1_var(--mono)] tw:hover:bg-accent-soft",
  "tw:[&.aa-picked]:text-surface tw:[&.aa-picked]:bg-accent",
].join(" ");
const HEADING = "tw:m-0 tw:mt-7 tw:mb-2 tw:text-[.78rem] tw:font-semibold tw:text-muted";
const FIX = [
  "aa-ag-finding tw:grid tw:grid-cols-[26px_minmax(0,1fr)_auto] tw:gap-x-3 tw:gap-y-1 tw:py-3",
  "tw:border-t tw:border-line tw:first:border-t-0",
].join(" ");
const FIX_NUMBER = ["tw:w-[22px]", "tw:text-muted tw:[font:600_1rem/1.45_var(--sans)] tw:[.aa-warn_&]:text-warn"].join(
  " ",
);
const FIXES = "tw:m-0 tw:py-1 tw:px-4 tw:list-none tw:rounded-xl tw:border tw:border-line tw:bg-surface";
const OPEN = [
  "aa-ag-open tw:inline-flex tw:items-center tw:gap-1 tw:self-start tw:p-0 tw:border-0 tw:[background:none]",
  "tw:cursor-pointer tw:whitespace-nowrap tw:text-accent-deep tw:text-[.85rem] tw:[&:is(html_*)]:[font-family:inherit]",
  "tw:hover:underline tw:underline-offset-[3px]",
].join(" ");
const TONE = { "": "", warn: "tw:text-warn", bad: "tw:text-bad" } as const;
const TROUBLE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-lg tw:bg-warn-soft tw:text-[.9rem]";

/** The [n] numbers a sentence cites, each opening its source. */
export function Cites({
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
            title={call ? `${sentence(call.words)}${call.summary ? `: ${call.summary}` : ""}` : `Step ${ref}`}
            aria-label={`Step ${ref}`}
            onClick={() => onCite(ref)}
          >
            {ref}
          </button>
        );
      })}
    </>
  );
}

/** What the agent says to do, a numbered list. */
export function Fixes({ fixes, cites }: { fixes: AgentFinding[]; cites: (text: string) => JSX.Element }) {
  return (
    <ol class={FIXES}>
      {fixes.map((finding, index) => (
        <Fix key={finding.message} finding={finding} number={index + 1} cites={cites} />
      ))}
    </ol>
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
      <span class={FIX_NUMBER}>{number}</span>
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
export function NoteList({ findings }: { findings: AgentFinding[] }) {
  return (
    <ul class="tw:m-0 tw:pl-4.5 tw:flex tw:flex-col tw:gap-2 tw:text-[.88rem] tw:leading-[1.6] tw:max-w-[80ch]">
      {findings.map((finding) => (
        <li key={finding.message} class={finding.level === "warn" ? "tw:text-ink" : "tw:text-muted"}>
          {finding.headline.length ? (
            <span class="tw:font-medium">
              <Prose parts={finding.headline} />.
            </span>
          ) : null}
          {finding.points.map((point, index) => (
            <span key={index} class="tw:text-muted">
              {" "}
              <Prose parts={point} />
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

function Notes({ findings }: { findings: AgentFinding[] }) {
  if (!findings.length) return null;
  return (
    <section class="aa-ag-notes">
      <h3 class={HEADING}>About this answer</h3>
      <NoteList findings={findings} />
    </section>
  );
}

/** The commands worth a closer look that no fix already opens. */
export function closerLooks(next: NextCall[], fixes: AgentFinding[]): NextCall[] {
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

/** The question in its bubble on the right, under what it was asked as and what the page showed when it came from one. */
export function Asked({ question, command, focus = [] }: { question: string; command: string; focus?: string[] }) {
  const isCheck = command !== "" && command !== ARTIFACT_COMMAND;
  return (
    <header class="aa-ag-asked tw:flex tw:flex-col tw:items-end tw:gap-1 tw:ml-auto tw:max-w-[min(78%,640px)]">
      {isCheck || focus.length ? (
        <p class={ASKED}>
          {isCheck ? <span class={COMMAND_MARK}>Ran a ready-made check</span> : null}
          {focus.length ? (
            <span class="aa-ag-asked-about">
              {isCheck ? " · " : ""}looking at {focus.join(" · ")}
            </span>
          ) : null}
        </p>
      ) : null}
      <p class={`${QUESTION}${command ? " aa-ag-asked-command" : ""}`}>{question}</p>
    </header>
  );
}

/** The numbers under an answer, its model first, then how to copy it. */
export function Footer({ turn }: { turn: AgentTurn }) {
  return (
    <p class="aa-ag-numbers tw:m-0 tw:mt-5 tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:text-[.78rem] tw:text-muted">
      {turn.model ? <span class="tw:font-medium">{turn.model}</span> : null}
      {numbersLine(turn.numbers, turn.calls.filter((call) => call.helper).length).map((part, index) => (
        <span key={part.text} class={TONE[part.tone]}>
          {index || turn.model ? "· " : ""}
          {part.text}
        </span>
      ))}
      {turn.runbooks.length ? <span>· followed {turn.runbooks.join(", ")}</span> : null}
      {turn.rechecked ? <span>· checked and corrected once</span> : null}
      <span class="tw:ml-auto">{turn.text ? <CopyButton text={turn.text} /> : null}</span>
    </p>
  );
}

/** How an answer went, for the agent's mark beside it: glad only for the one that has just come. */
export function turnMood(trouble: string, isAsking: boolean, isFresh: boolean): Mood {
  if (isAsking) return "asking";
  if (trouble) return moodOfError(trouble);
  return isFresh ? "cheering" : "";
}

/** What went wrong, with a way to ask again when that could help. */
export function Trouble({ trouble, onRetry }: { trouble: string; onRetry?: (() => void) | undefined }) {
  return (
    <div class={`${TROUBLE} tw:mb-4 tw:flex tw:items-start tw:gap-3`}>
      <p class="tw:m-0 tw:flex-1">{trouble}</p>
      {onRetry ? (
        <button type="button" class={`aa-ag-retry ${GHOST} tw:shrink-0`} onClick={onRetry}>
          <RotateCcw size={14} aria-hidden="true" /> Try again
        </button>
      ) : null}
    </div>
  );
}

interface MadeProps {
  turn: AgentTurn;
  cites: (text: string) => JSX.Element;
  openPage?: string;
  onOpenPage?: ((page: AgentPageInfo) => void) | undefined;
}

/** What the agent made for the answer: its charts, pages and files. */
export function Made({ turn, cites, openPage = "", onOpenPage }: MadeProps) {
  return (
    <>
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
            <ArtifactCard key={page.id} page={page} isOpen={page.id === openPage} onOpen={onOpenPage} />
          ))}
        </div>
      ) : null}
      {turn.files?.length ? (
        <div class="aa-ag-files tw:flex tw:flex-col tw:gap-3 tw:mt-6">
          {turn.files.map((file) => (
            <FileCard key={file.id} file={file} cites={cites} />
          ))}
        </div>
      ) : null}
    </>
  );
}

interface AnsweredProps {
  turn: AgentTurn;
  calls: Map<number, AgentCall>;
  /** What it was watched doing while the page was open (its thoughts too), [] for an answer from before. */
  watched?: WorkItem[] | undefined;
  /** The call open in a trail, 0 for none. */
  picked: number;
  onCite: (ref: number) => void;
  onChoose: (choice: "go" | "smaller" | "skip") => void;
  busy: boolean;
  /** Whether it was answered while the page was open: its paragraphs then come in one after another. */
  fresh?: boolean;
  /** Asks the question again, for an answer that failed (lib/agent.ts's canRetry); none when it can't be. */
  onRetry?: (() => void) | undefined;
  /** Asks for a page of this answer; none while the agent is at work. */
  onMake?: ((kind: ArtifactKind) => void) | undefined;
  /** The page open beside the conversation, by its ID. */
  openPage?: string;
  /** Opens a page beside the conversation; without it, a page opens over the whole window. */
  onOpenPage?: ((page: AgentPageInfo) => void) | undefined;
}

/** An answer without its question: its work, its words and what comes with them. */
function AnswerBody({
  turn,
  calls,
  watched,
  picked,
  onCite,
  onChoose,
  busy,
  fresh = false,
  onRetry,
  onMake,
  openPage = "",
  onOpenPage,
  look = "document",
}: AnsweredProps & { look?: MarkdownLook }) {
  const cites = useMemo(
    () => (text: string) => <Cites text={text} calls={calls} picked={picked} onCite={onCite} />,
    [calls, picked, onCite],
  );
  const trouble = troubleOf(turn);
  const waiting = turn.waiting[0];
  const fixes = turn.findings.filter((finding) => finding.from_agent);
  const notes = turn.findings.filter((finding) => !finding.from_agent);
  const looks = closerLooks(turn.next, fixes);
  const items = useMemo(() => trailOf(turn.calls, watched), [turn.calls, watched]);
  const isFailing = Boolean(trouble) || turn.calls.some((call) => call.state === "err");
  return (
    <div class="tw:flex tw:flex-col tw:gap-4 tw:min-w-0 tw:pt-[3px]">
      {waiting && !busy ? (
        <>
          <Plan plan={turn.plan} live={false} />
          <Waiting call={waiting} onChoose={onChoose} />
        </>
      ) : null}
      {waiting ? null : (
        <>
          <Trail
            items={items}
            plan={turn.plan}
            took={turn.numbers.seconds}
            trouble={isFailing}
            picked={picked}
            onPick={onCite}
          />
          <div class={`${ANSWER}${fresh ? "" : " aa-seen"}`}>
            {trouble ? <Trouble trouble={trouble} onRetry={onRetry} /> : null}
            {turn.case ? (
              <MarkContext.Provider value={cites}>
                <div class="tw:mb-5">
                  <LazyCaseView found={turn.case} isLive={false} />
                </div>
              </MarkContext.Provider>
            ) : null}
            {turn.answer.length ? (
              <MarkContext.Provider value={cites}>
                <Markdown nodes={turn.answer} look={look} />
              </MarkContext.Provider>
            ) : (
              <p class="tw:m-0 tw:text-muted">
                It stopped before it wrote an answer: what it read is in the steps above.
              </p>
            )}
            <Made turn={turn} cites={cites} openPage={openPage} onOpenPage={onOpenPage} />
            {fixes.length ? (
              <section class="aa-ag-fixes">
                <h3 class={HEADING}>What to do</h3>
                <Fixes fixes={fixes} cites={cites} />
              </section>
            ) : null}
            <Notes findings={notes} />
            {looks.length ? (
              <p class="aa-ag-next tw:m-0 tw:mt-5 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-4 tw:gap-y-1 tw:text-[.84rem] tw:text-muted">
                <span>Look closer</span>
                {looks.map((next) => (
                  <LookCloser key={next.call} next={next} />
                ))}
              </p>
            ) : null}
            {onMake && turn.text && !turn.pages?.length ? <MakeArtifact turn={turn} onMake={onMake} /> : null}
            <Footer turn={turn} />
          </div>
        </>
      )}
    </div>
  );
}

/** A question and its answer. `calls` holds every call of the conversation by ref, for the citations. */
export function Answered(props: AnsweredProps) {
  const { turn, fresh = false } = props;
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-5">
      <Asked question={turn.question} command={turn.command} focus={turn.focus ?? []} />
      <div class={REPLY}>
        <AgentMark size={34} mood={turnMood(troubleOf(turn), turn.waiting.length > 0, fresh)} />
        <AnswerBody {...props} />
      </div>
    </article>
  );
}

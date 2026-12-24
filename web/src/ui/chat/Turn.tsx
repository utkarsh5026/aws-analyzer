/**
 * One question on the Chat page and what came back, read as prose rather than a report: the question in a bubble, the
 * answer with its cited spans underlined and each [n] a button that opens the passage beside it, the sources as small
 * chips (a search's passages as cards), a warning only when there is one, and a quiet line of numbers with what to do next. While an answer is
 * written it's laid out as it comes; one that failed keeps its question and what was written, to ask again.
 */

import { RotateCcw, TextSearch } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { ChatTurn } from "../../api/chat";
import { CopyButton } from "../../blocks/actions";
import { HitText, ScoreBar } from "../../blocks/Bedrock";
import { scoreText } from "../../blocks/bedrockParts";
import type { MarkdownNode, Source } from "../../blocks/bedrockTypes";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { PlainReport } from "../../blocks/Report";
import { citedNumbers, sourceName, turnFacts, turnParts } from "../../lib/chat";
import { readDenied } from "../../lib/denied";
import { moodOfError } from "../../lib/nim";
import { AccessNeeded } from "../AccessNeeded";
import { Icon } from "../Icon";
import { SHINE } from "../look";
import { Nim } from "../nim/Nim";
import type { Answering, Asking, Failed } from "./useChat";

const TURN = "aa-chat-turn tw:flex tw:flex-col tw:gap-5";
const QUESTION = [
  "aa-chat-question tw:self-end tw:max-w-[80%] tw:m-0 tw:py-2.5 tw:px-4 tw:rounded-2xl tw:rounded-br-md",
  "tw:bg-accent-soft tw:text-ink tw:leading-[1.5] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");
const REPLY = [
  "aa-chat-answer tw:min-w-0 tw:text-[1rem] tw:[&_.aa-md]:text-[16px]",
  "tw:[&_.aa-md-cited]:bg-transparent tw:[&_.aa-md-cited]:underline tw:[&_.aa-md-cited]:decoration-accent/35",
  "tw:[&_.aa-md-cited]:decoration-1 tw:[&_.aa-md-cited]:underline-offset-4",
].join(" ");
const MARK = [
  "aa-md-mark tw:inline-grid tw:place-items-center tw:min-w-[1.5em] tw:h-[1.5em] tw:px-1 tw:ml-[3px] tw:border-0",
  "tw:rounded-[5px] tw:bg-paper-2 tw:text-accent-deep tw:font-mono tw:text-[.7rem] tw:leading-none tw:font-medium",
  "tw:align-[.14em] tw:cursor-pointer tw:hover:bg-accent-soft tw:[&.aa-on]:bg-accent tw:[&.aa-on]:text-surface",
].join(" ");
const CHIPS = "aa-chat-sources tw:flex tw:flex-wrap tw:gap-2 tw:mt-4";
const FOUND = "aa-chat-sources aa-found tw:grid tw:gap-2 tw:mt-3";
const SOURCE = [
  "aa-chat-source tw:min-w-0 tw:border tw:border-line tw:rounded-[10px] tw:bg-surface tw:font-sans tw:text-left",
  "tw:text-ink tw:cursor-pointer tw:hover:border-accent tw:[transition:border-color_.12s_ease]",
  "tw:motion-reduce:[transition:none] tw:[&.aa-on]:border-accent tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const CHIP = `${SOURCE} tw:inline-flex tw:items-center tw:gap-2 tw:max-w-full tw:py-1.5 tw:px-2.5 tw:text-[.84rem]`;
const CARD = `${SOURCE} tw:flex tw:flex-col tw:gap-1 tw:py-2.5 tw:px-3`;
const CARD_HEAD = "tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-[.84rem] tw:font-medium";
const NUMBER = [
  "aa-chat-source-number tw:flex-none tw:grid tw:place-items-center tw:min-w-[1.6em] tw:h-[1.6em] tw:rounded-[5px]",
  "tw:bg-paper-2 tw:text-accent-deep tw:font-mono tw:text-[.7rem]",
].join(" ");
const SNIPPET = [
  "tw:text-muted tw:text-[.8rem] tw:leading-[1.5] tw:[display:-webkit-box] tw:[-webkit-box-orient:vertical]",
  "tw:overflow-hidden tw:[-webkit-line-clamp:3]",
  "tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-ink tw:[&_mark]:rounded-xs",
].join(" ");
const FACTS = [
  "aa-chat-facts tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:mt-4 tw:mb-0 tw:mx-0 tw:text-muted",
  "tw:text-[.8rem]",
].join(" ");
const ACTION = [
  "aa-chat-action tw:inline-flex tw:items-center tw:p-0 tw:border-0 tw:[background:none] tw:font-sans",
  "tw:text-[.8rem] tw:text-muted tw:cursor-pointer tw:[&:hover:not(:disabled)]:text-accent",
  "tw:disabled:opacity-50 tw:disabled:cursor-default",
].join(" ");
const GROUNDED = "grounded";
const GROUNDED_MEANS = "How much of the answer's text cites a passage; the rest is the model's own words";
const TROUBLE = [
  "aa-chat-problem tw:flex tw:items-center tw:gap-3 tw:py-2.5 tw:px-3.5 tw:rounded-xl tw:bg-warn-soft",
  "tw:text-[.9rem]",
].join(" ");

/** An answer's [n]: a button per source it names. */
function Marks({ text, picked, onCite }: { text: string; picked: number; onCite: (number: number) => void }) {
  return (
    <>
      {citedNumbers(text).map((number) => (
        <button
          key={number}
          type="button"
          class={`${MARK}${number === picked ? " aa-on" : ""}`}
          aria-label={`Source ${number}`}
          title="Read the passage it cites"
          onClick={() => onCite(number)}
        >
          {number}
        </button>
      ))}
    </>
  );
}

interface SourceProps {
  source: Source;
  isPicked: boolean;
  onPick: () => void;
}

/** A source under an answer that cites it: its number and file, the passage a click away. */
function SourceChip({ source, isPicked, onPick }: SourceProps) {
  return (
    <button
      type="button"
      class={`${CHIP}${isPicked ? " aa-on" : ""}`}
      aria-pressed={isPicked}
      title={source.uri}
      onClick={onPick}
    >
      <span class={NUMBER}>{source.number}</span>
      <span class="tw:truncate">{sourceName(source)}</span>
    </button>
  );
}

/** A passage a search found: its file, how well it matched and its first words, since there's no answer to read. */
function SourceCard({ source, isPicked, onPick }: SourceProps) {
  return (
    <button
      type="button"
      class={`${CARD}${isPicked ? " aa-on" : ""}`}
      aria-pressed={isPicked}
      title={source.uri}
      onClick={onPick}
    >
      <span class={CARD_HEAD}>
        <span class={NUMBER}>{source.number}</span>
        <span class="tw:truncate">{sourceName(source)}</span>
        {source.score === null ? null : (
          <span
            class="tw:ml-auto tw:flex-none tw:inline-flex tw:items-center tw:gap-1.5 tw:text-muted tw:font-normal tw:text-[.76rem]"
            title="Relevance: compare it with this search's other scores only"
          >
            <ScoreBar share={source.score_share} />
            {scoreText(source.score)}
          </span>
        )}
      </span>
      <span class={SNIPPET}>
        <HitText parts={source.snippet} />
      </span>
    </button>
  );
}

function Question({ text }: { text: string }) {
  return <p class={QUESTION}>{text}</p>;
}

interface TurnProps {
  /** Its place on the page, which History scrolls to. */
  id: string;
  turn: ChatTurn;
  /** The source open beside the conversation, 0 for none of this turn's. */
  picked: number;
  busy: boolean;
  onSource: (number: number) => void;
  onAsk: (asking: Asking) => void;
}

/** A question and its answer (or the passages a search found). */
export function Turn({ id, turn, picked, busy, onSource, onAsk }: TurnProps) {
  const { answer, sources, rest } = useMemo(() => turnParts(turn.report), [turn.report]);
  const drawMark = (text: string): ComponentChildren => <Marks text={text} picked={picked} onCite={onSource} />;
  const SourceFace = answer ? SourceChip : SourceCard;
  const found = `${sources.length} ${sources.length === 1 ? "passage" : "passages"}, best first`;
  return (
    <article id={id} class={`${TURN} tw:scroll-mt-[calc(var(--chat-top)_+_20px)]`}>
      <Question text={turn.question} />
      <div class={REPLY}>
        {answer ? (
          <section class="aa-bk-answer" aria-label="Answer">
            <MarkContext.Provider value={drawMark}>
              <Markdown nodes={answer.blocks} look="document" />
            </MarkContext.Provider>
          </section>
        ) : (
          <p class="tw:m-0 tw:font-medium">{sources.length ? found : "No passage matches this question."}</p>
        )}
        {sources.length ? (
          <section class={answer ? CHIPS : FOUND} aria-label="Sources">
            {sources.map((source) => (
              <SourceFace
                key={source.number}
                source={source}
                isPicked={source.number === picked}
                onPick={() => onSource(source.number)}
              />
            ))}
          </section>
        ) : null}
        {rest.blocks.length ? (
          <div class="aa-chat-rest tw:mt-5">
            <PlainReport report={rest} service="bedrock_chat" />
          </div>
        ) : null}
        <p class={FACTS}>
          {turnFacts(turn).map((fact) => (
            <span key={fact} title={fact.endsWith(GROUNDED) ? GROUNDED_MEANS : undefined}>
              {fact}
            </span>
          ))}
          <span class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-3.5">
            {turn.text ? <CopyButton text={turn.text} /> : null}
            <button
              type="button"
              class={ACTION}
              disabled={busy}
              title={
                answer
                  ? "Search for the same question: every passage it finds, cited or not"
                  : "Ask the model to answer this question"
              }
              onClick={() => onAsk({ question: turn.question, retrieveOnly: Boolean(answer) })}
            >
              <Icon of={answer ? TextSearch : RotateCcw} size={14} />
              {answer ? "All passages found" : "Answer it"}
            </button>
          </span>
        </p>
      </div>
    </article>
  );
}

function Written({ nodes, isLive }: { nodes: MarkdownNode[]; isLive: boolean }) {
  if (!nodes.length) return null;
  return (
    <div class={isLive ? "aa-chat-live" : "tw:opacity-70"}>
      <Markdown nodes={nodes} look="document" />
    </div>
  );
}

/** The question being answered: Nim at work until the first words come, then the answer as it's written. */
export function Writing({ answering }: { answering: Answering }) {
  const words = answering.retrieveOnly ? "Searching the documents…" : "Reading the documents…";
  return (
    <article class={TURN} aria-busy="true">
      <Question text={answering.question} />
      <div class={`${REPLY} aa-chat-writing`} aria-live="polite">
        {answering.written.length ? (
          <Written nodes={answering.written} isLive />
        ) : (
          <p class="tw:m-0 tw:flex tw:items-center tw:gap-2.5">
            <Nim mood="working" size={30} isSmall />
            <span class={SHINE}>{words}</span>
          </p>
        )}
      </div>
    </article>
  );
}

/** Words about something that went wrong, with what to do about it. */
export function Trouble({ children, onRetry }: { children: string; onRetry?: () => void }) {
  const denied = readDenied(children);
  if (denied) return <AccessNeeded denied={denied} words={children} isSmall />;
  return (
    <div class={TROUBLE} role="status">
      <Nim mood={moodOfError(children)} size={30} isSmall />
      <span class="tw:flex-1 tw:min-w-0 tw:[overflow-wrap:anywhere]">{children}</span>
      {onRetry ? (
        <button type="button" class={`${ACTION} tw:flex-none tw:[&]:text-accent-deep tw:font-medium`} onClick={onRetry}>
          <Icon of={RotateCcw} size={14} />
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** A question that got no answer: what was written of it, why it ended, and Try again. */
export function Unanswered({ failed, onRetry }: { failed: Failed; onRetry: () => void }) {
  return (
    <article class={TURN}>
      <Question text={failed.question} />
      <div class={`${REPLY} tw:flex tw:flex-col tw:gap-4`}>
        <Written nodes={failed.written} isLive={false} />
        <Trouble onRetry={onRetry}>{failed.why}</Trouble>
      </div>
    </article>
  );
}

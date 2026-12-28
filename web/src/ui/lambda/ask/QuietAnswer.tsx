/**
 * An answer about code, shown whole and told apart by its type (lib/answerShape.ts): its first sentence the largest, a
 * bold title per point beside the line of code it's about, each explanation smaller and quieter under its title, its
 * sections the same way. What the page adds about the answer is folded under it, then come the change it suggests, what to ask next and one quiet line of what it read. The side panel and the editor's tab draw it whole
 * (QuietAnswer); the notes in the code draw the same parts between the lines (CodeNotes.tsx).
 */

import { ChevronRight } from "lucide-preact";
import type { ComponentChildren, JSX } from "preact";
import { useCallback, useMemo, useState } from "preact/hooks";
import type { AgentTurn } from "../../../api/agent";
import { Inlines, MarkContext, Markdown, TextContext } from "../../../blocks/Markdown";
import { callsByRef, canRetry, sentence, trailOf, troubleOf, turnKey } from "../../../lib/agent";
import { type AnswerPoint, type AnswerShape, shapeOf, wordsOf } from "../../../lib/answerShape";
import { type CodeLines, linesOfTurn } from "../../../lib/codeAsk";
import { followUpsOf } from "../../../lib/followUps";
import { Cites, closerLooks, Fixes, Footer, Made, NoteList, Trouble, Waiting } from "../../agent/Answer";
import { LookCloser, Trail } from "../../agent/Work";
import { LazyCaseView } from "../../investigate/LazyCaseView";
import { ChangeButtons, LineNumbers, LinesLinked } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const TEXT = "tw:text-[length:var(--aa-chat-px)] tw:leading-[1.5]";
const HEADLINE = [
  "aa-ask-headline tw:m-0 tw:font-semibold tw:leading-[1.4] tw:[text-wrap:pretty] tw:[overflow-wrap:anywhere]",
  "tw:text-[length:calc(var(--aa-chat-px)_+_3px)] tw:[.aa-ask-tab_&]:text-[length:calc(var(--aa-chat-px)_+_5px)]",
  "tw:tracking-[-.01em]",
].join(" ");
const POINT = [
  "aa-ask-point tw:grid tw:grid-cols-[34px_minmax(0,1fr)] tw:gap-x-1.5 tw:w-full tw:pt-2 tw:pb-0.5 tw:px-0 tw:border-0",
  "tw:[background:none] tw:text-ink tw:text-left tw:cursor-pointer tw:[&:is(html_*)]:font-sans",
  "tw:[&:is(html_*)]:font-semibold",
  "tw:[&:is(html_*)]:leading-[1.45] tw:[&:is(html_*)]:text-[length:var(--aa-chat-px)]",
  "tw:[&:hover_.aa-ask-number]:text-ink tw:[&:hover_.aa-ask-number]:underline",
].join(" ");
/** An explanation: a step smaller than its title and quieter, its own bold words in ink. */
export const BODY = [
  "aa-ask-body tw:text-muted tw:text-[length:calc(var(--aa-chat-px)_-_1px)] tw:[&_.aa-md]:leading-[1.5]",
  "tw:[&_.aa-md_strong]:text-ink tw:[&_.aa-md_strong]:font-semibold tw:[&_.aa-md_ul]:pl-4 tw:[&_.aa-md_ol]:pl-4",
  "tw:[&_.aa-md_li]:mb-1",
].join(" ");
const DETAIL = `aa-ask-detail tw:ml-10 tw:mb-2.5 ${BODY}`;
const SECTION_NAME = "tw:mt-0 tw:mx-0 tw:mb-1 tw:font-semibold tw:text-[length:var(--aa-chat-px)] tw:leading-[1.45]";
const CODE_LINE = [
  "aa-ask-code-line tw:block tw:ml-10 tw:mb-1.5 tw:py-1 tw:px-2.5 tw:rounded-md tw:bg-paper tw:truncate",
  "tw:[font:.76rem/1.6_var(--mono)]",
].join(" ");
const FOLD = "aa-ask-fold tw:group tw:border-t tw:border-line";
const FOLD_NAME = [
  "tw:flex tw:items-center tw:gap-1.5 tw:py-2 tw:list-none tw:cursor-pointer tw:font-medium",
  "tw:[&::-webkit-details-marker]:hidden",
].join(" ");
const FOLD_CHEVRON = "tw:flex-none tw:text-muted tw:group-open:rotate-90";
const NEXT = [
  "aa-ask-next tw:py-1 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink tw:text-left",
  "tw:[font:500_.82rem/1.4_var(--sans)] tw:cursor-pointer tw:hover:bg-accent-soft tw:disabled:opacity-50",
  "tw:disabled:cursor-default",
].join(" ");

/** What an answer's parts share: its shape, and how a citation in them opens the call it cites. */
export interface AnswerView {
  turn: AgentTurn;
  shape: AnswerShape;
  /** The file its lines are in. */
  file: string;
  fileLines: number;
  picked: number;
  cite: (ref: number) => void;
  cites: (text: string) => JSX.Element;
}

/** An answer ready to draw; null without one. `file` is the one open, of `fileLines` lines. */
export function useAnswerView(ask: CodeAsk, turn: AgentTurn | null, file: string, fileLines: number) {
  const { turns } = ask.conversation;
  const [picked, setPicked] = useState(0);
  const calls = useMemo(() => callsByRef(turns, []), [turns]);
  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const cites = useMemo(
    () => (text: string) => <Cites text={text} calls={calls} picked={picked} onCite={cite} />,
    [calls, picked, cite],
  );
  const itsFile = (turn && linesOfTurn(turn)?.file) || file;
  const itsLines = itsFile === file ? fileLines : Number.POSITIVE_INFINITY;
  const shape = useMemo(() => (turn ? shapeOf(turn.answer, itsLines) : null), [turn, itsLines]);
  return useMemo<AnswerView | null>(
    () => (turn && shape ? { turn, shape, file: itsFile, fileLines: itsLines, picked, cite, cites } : null),
    [turn, shape, itsFile, itsLines, picked, cite, cites],
  );
}

/** Its parts' words with the lines they name linked to the code, and its citations to the calls they cite. */
export function AnswerWords({
  ask,
  view,
  onGo,
  children,
}: {
  ask: CodeAsk;
  view: AnswerView;
  onGo: (lines: CodeLines) => void;
  children: ComponentChildren;
}) {
  return (
    <LinesLinked file={view.file} fileLines={view.fileLines} onCite={ask.cite} onGo={onGo}>
      <MarkContext.Provider value={view.cites}>{children}</MarkContext.Provider>
    </LinesLinked>
  );
}

/** What it says first: what went wrong, if anything did, its headline and what else it opens with. */
export function Opening({ ask, view }: { ask: CodeAsk; view: AnswerView }) {
  const { turn, shape } = view;
  const trouble = troubleOf(turn);
  const lines = linesOfTurn(turn);
  const isAgain = canRetry(turn, ask.conversation.turns) && ask.canAsk;
  return (
    <>
      {trouble ? (
        <Trouble trouble={trouble} onRetry={isAgain ? () => ask.ask(turn.question, lines) : undefined} />
      ) : null}
      {shape.headline.length ? (
        <h3 class={HEADLINE}>
          <Inlines nodes={shape.headline} />
        </h3>
      ) : null}
      {shape.sub.length ? (
        <p class={`tw:mt-1 tw:mb-0 ${BODY}`}>
          <Inlines nodes={shape.sub} />
        </p>
      ) : null}
      {turn.answer.length ? null : (
        <p class="tw:m-0 tw:text-muted">It stopped before it wrote an answer: what it read is in the steps below.</p>
      )}
      {shape.text.length ? (
        <div class={shape.headline.length ? `tw:mt-2 ${BODY}` : "tw:font-medium tw:[&_.aa-md]:leading-[1.5]"}>
          <Markdown nodes={shape.text} look="compact" />
        </div>
      ) : null}
    </>
  );
}

function Fold({
  name,
  count = 0,
  isWarning = false,
  children,
}: {
  name: ComponentChildren;
  count?: number;
  isWarning?: boolean;
  children: ComponentChildren;
}) {
  return (
    <details class={FOLD}>
      <summary class={`${FOLD_NAME} ${isWarning ? "tw:text-warn" : ""}`}>
        <ChevronRight size={14} class={FOLD_CHEVRON} aria-hidden="true" />
        {name}
        {count ? <span class="tw:ml-auto tw:font-normal tw:text-muted">{count}</span> : null}
      </summary>
      <div class="tw:pb-2.5">{children}</div>
    </details>
  );
}

/** A part of the answer under its name, always open. */
function Section({ name, children }: { name: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="aa-ask-section tw:border-t tw:border-line tw:pt-2.5 tw:pb-2">
      <h4 class={SECTION_NAME}>{name}</h4>
      <div class={BODY}>{children}</div>
    </section>
  );
}

/** The rest of what it says, its sections and what to do; then, folded, the page's notes about it and where to look. */
export function Rest({ view }: { view: AnswerView }) {
  const { turn, shape, cites } = view;
  const fixes = turn.findings.filter((finding) => finding.from_agent);
  const notes = turn.findings.filter((finding) => !finding.from_agent);
  const looks = closerLooks(turn.next, fixes);
  return (
    <>
      {turn.case ? (
        <div class="tw:mt-3">
          <LazyCaseView found={turn.case} isLive={false} />
        </div>
      ) : null}
      <Made turn={turn} cites={cites} />
      <div class={`aa-ask-rest ${shape.points.length ? "" : "tw:mt-3"}`}>
        {shape.sections.map(({ title, nodes }) => (
          <Section key={wordsOf(title)} name={<Inlines nodes={title} />}>
            <Markdown nodes={nodes} look="compact" />
          </Section>
        ))}
        {fixes.length ? (
          <Section name="What to do">
            <div class="aa-ag-fixes">
              <Fixes fixes={fixes} cites={cites} />
            </div>
          </Section>
        ) : null}
        {notes.length ? (
          <Fold
            name="About this answer"
            count={notes.length}
            isWarning={notes.some((finding) => finding.level === "warn")}
          >
            <NoteList findings={notes} />
          </Fold>
        ) : null}
        {looks.length ? (
          <Fold name="Look closer" count={looks.length}>
            <p class="tw:m-0 tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1">
              {looks.map((next) => (
                <LookCloser key={next.call} next={next} />
              ))}
            </p>
          </Fold>
        ) : null}
      </div>
    </>
  );
}

/** Its change, what to ask next (the newest answer's only) and the quiet line of what it read, which opens. */
export function Closing({ ask, view }: { ask: CodeAsk; view: AnswerView }) {
  const { turn, picked, cite } = view;
  const { turns, asking, watched } = ask.conversation;
  const seen = watched.get(turnKey(turn));
  const items = useMemo(() => trailOf(turn.calls, seen), [turn.calls, seen]);
  const isFailing = Boolean(troubleOf(turn)) || turn.calls.some((call) => call.state === "err");
  const next = turns.at(-1) === turn ? followUpsOf(turns, Boolean(asking)) : [];
  const footer = <Footer turn={turn} />;
  return (
    <>
      {turn.suggested?.length || next.length ? (
        <div class="aa-ask-actions tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-3">
          <ChangeButtons turn={turn} ask={ask} />
          {next.map((question) => (
            <button
              key={question}
              type="button"
              class={NEXT}
              disabled={!ask.canAsk}
              onClick={() => ask.ask(question, ask.lines)}
            >
              {question}
            </button>
          ))}
        </div>
      ) : null}
      <div class="tw:mt-2">
        {items.length || turn.plan.length ? (
          <Trail
            items={items}
            plan={turn.plan}
            took={turn.numbers.seconds}
            trouble={isFailing}
            picked={picked}
            onPick={cite}
          >
            {footer}
          </Trail>
        ) : (
          footer
        )}
      </div>
    </>
  );
}

/** A choice a paused question waits for, in place of an answer. */
export function Paused({ ask, turn }: { ask: CodeAsk; turn: AgentTurn }) {
  const call = turn.waiting[0];
  return call ? <Waiting call={call} onChoose={ask.conversation.choose} /> : null;
}

interface PointsProps {
  ask: CodeAsk;
  view: AnswerView;
  /** A line of the file as it's written, to show with its point; without it, none. */
  codeAt?: ((line: number) => string) | undefined;
  onGo: (lines: CodeLines) => void;
}

function Points({ ask, view, codeAt, onGo }: PointsProps) {
  const { points, pointsTitle } = view.shape;
  if (!points.length) return null;
  const press = ({ lines }: AnswerPoint) => {
    if (!lines) return;
    ask.light({ file: view.file, ...lines });
    onGo({ file: view.file, ...lines });
  };
  return (
    <>
      {pointsTitle.length ? <h4 class={`${SECTION_NAME} tw:[&:is(html_*)]:mt-3`}>{wordsOf(pointsTitle)}</h4> : null}
      <ul class="aa-ask-points tw:mt-2.5 tw:mx-0 tw:mb-0 tw:p-0 tw:list-none">
        {points.map((point, index) => {
          const { lines, title, detail } = point;
          return (
            <li key={index} class="tw:border-t tw:border-line">
              <button
                type="button"
                class={POINT}
                onClick={() => press(point)}
                onPointerEnter={() => ask.cite(lines ? { file: view.file, ...lines } : null)}
                onPointerLeave={() => ask.cite(null)}
              >
                <LineNumbers lines={lines} />
                <TextContext.Provider value={null}>
                  <span>
                    <Inlines nodes={title} />
                  </span>
                </TextContext.Provider>
              </button>
              {codeAt && lines ? <code class={CODE_LINE}>{codeAt(lines.first).trim()}</code> : null}
              {detail.length ? (
                <div class={DETAIL}>
                  <Markdown nodes={detail} look="compact" />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

interface QuietAnswerProps extends Omit<PointsProps, "view"> {
  turn: AgentTurn;
  file: string;
  fileLines: number;
}

export function QuietAnswer({ ask, turn, file, fileLines, codeAt, onGo }: QuietAnswerProps) {
  const view = useAnswerView(ask, turn, file, fileLines);
  const lines = linesOfTurn(turn);
  if (!view) return null;
  return (
    <section class={`aa-ask-answer ${TEXT}`} aria-label={turn.question}>
      <p class="aa-ask-question tw:flex tw:items-baseline tw:gap-2 tw:mt-0 tw:mb-1.5 tw:text-muted tw:text-[.82rem]">
        <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{sentence(turn.question)}</span>
        <span class="tw:ml-auto">
          <LineNumbers lines={lines} />
        </span>
      </p>
      {turn.waiting.length ? (
        <Paused ask={ask} turn={turn} />
      ) : (
        <AnswerWords ask={ask} view={view} onGo={onGo}>
          <Opening ask={ask} view={view} />
          <Points ask={ask} view={view} codeAt={codeAt} onGo={onGo} />
          <Rest view={view} />
          <Closing ask={ask} view={view} />
        </AnswerWords>
      )}
    </section>
  );
}

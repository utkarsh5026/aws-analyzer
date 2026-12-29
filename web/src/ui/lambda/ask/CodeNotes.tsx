/**
 * The chat written into the code: a card above the lines asked about with the answer's headline, each point as a note
 * under its own line, and a card below them with what can wait, what to ask next and the box. One point is current,
 * its line lit and its words in full; the arrows in the first card step through them. The notes step aside while a
 * suggested change is drawn. The editor places the parts (code/monaco/parts.ts); they're drawn here, into elements of the
 * hook's own.
 */

import { ChevronDown, ChevronUp } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useEffect, useMemo, useState } from "preact/hooks";
import { Inlines, Markdown, TextContext } from "../../../blocks/Markdown";
import type { Placed } from "../../../code/assist";
import type { Viewer } from "../../../code/editor";
import { sentence, turnKey } from "../../../lib/agent";
import { type AnswerPoint, pointsSpan, wordsOf } from "../../../lib/answerShape";
import { type CodeLines, isSameLines, type LineRange, linesOfTurn, linesWords, placeOf } from "../../../lib/codeAsk";
import { NARROW_ANSWERS } from "../../agent/parts";
import { Icon } from "../../Icon";
import { AskBox } from "./AskBox";
import { ChatTools, chatStyle } from "./ChatTools";
import { ICON_BUTTON } from "./parts";
import { type AnswerView, AnswerWords, BODY, Closing, Opening, Paused, Rest, useAnswerView } from "./QuietAnswer";
import { Blocked, LeftNotes, QuickQuestions, Underway } from "./Unanswered";
import type { CodeAsk } from "./useCodeAsk";

export const HOST_CLASS = "aa-cm-host-part";
const NOTE_CLASS = "aa-cm-note-part";
const CARD = [
  "aa-ask-card tw:max-w-[700px] tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-paper",
  "tw:text-[length:var(--aa-chat-px)] tw:leading-[1.5] tw:motion-safe:[animation:aa-notice-in_.2s_ease-out]",
  NARROW_ANSWERS,
].join(" ");
const WAS = [
  "aa-ask-was tw:py-0.5 tw:px-[7px] tw:border-0 tw:rounded-md tw:[background:none] tw:text-muted tw:whitespace-nowrap",
  "tw:truncate tw:[font:.78rem/1.5_var(--sans)] tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:min-w-10 tw:[&[aria-current='true']]:shrink-[.2] tw:[&[aria-current='true']]:text-ink",
  "tw:[&[aria-current='true']]:font-semibold",
].join(" ");
const NOTE = [
  "aa-ask-note tw:block tw:max-w-[640px] tw:mb-1 tw:py-0.5 tw:px-2.5 tw:-ml-2.5 tw:rounded-md tw:text-muted",
  "tw:font-sans tw:text-[length:var(--aa-chat-px)] tw:leading-[1.45] tw:cursor-pointer",
  "tw:motion-safe:[animation:aa-notice-in_.2s_ease-out]",
  "tw:[&.aa-on]:py-1.5 tw:[&.aa-on]:mb-1.5 tw:[&.aa-on]:bg-warn-soft tw:[&.aa-on]:text-ink",
].join(" ");
const NOTE_TITLE = [
  "tw:p-0 tw:border-0 tw:[background:none] tw:text-ink tw:text-left tw:cursor-pointer tw:font-semibold",
  "tw:[&:is(html_*)]:font-sans tw:[&:is(html_*)]:text-[length:inherit] tw:[&:is(html_*)]:leading-[inherit]",
  "tw:hover:underline tw:underline-offset-3",
].join(" ");
const DEEPEST_INDENT = 24;
const NEAR_LINES = 8;
/** How many of the questions about the same lines the first card names; the side panel has them all. */
const QUESTIONS_MOST = 3;

/** An element the editor can place in the code, with `name` as its class. */
export function useHost(name: string): HTMLElement {
  return useMemo(() => {
    const host = document.createElement("div");
    host.className = name;
    return host;
  }, [name]);
}

/** A point with the lines it's about, which is where its note goes. */
type PlacedPoint = AnswerPoint & { lines: LineRange };

function isPlaced(point: AnswerPoint): point is PlacedPoint {
  return point.lines !== null;
}

/** The lines asked about with the points close by, so the cards go round them too; one far off stays outside. */
function spanWith(anchor: LineRange, points: PlacedPoint[]): LineRange {
  const isNear = ({ lines }: PlacedPoint) =>
    lines.last >= anchor.first - NEAR_LINES && lines.first <= anchor.last + NEAR_LINES;
  const near = points.filter(isNear).map(({ lines }) => lines);
  return {
    first: Math.min(anchor.first, ...near.map(({ first }) => first)),
    last: Math.max(anchor.last, ...near.map(({ last }) => last)),
  };
}

function indentOf(line: string): number {
  return Math.min(DEEPEST_INDENT, line.length - line.trimStart().length);
}

/** The questions asked about these lines, a click showing its answer. */
function Questions({ ask, lines }: { ask: CodeAsk; lines: CodeLines }) {
  const { turns, asking, unanswered } = ask.conversation;
  const shown = ask.shown ? turnKey(ask.shown) : "";
  const here = turns.filter((turn) => turnKey(turn) === shown || isSameLines(linesOfTurn(turn), lines));
  const recent = new Set(here.slice(-QUESTIONS_MOST));
  const listed = here.filter((turn) => recent.has(turn) || turnKey(turn) === shown);
  const more = here.length - listed.length;
  const current = asking?.work.question ?? unanswered?.question;
  return (
    <span class="tw:flex tw:flex-1 tw:gap-0.5 tw:min-w-0 tw:-ml-[7px] tw:overflow-hidden">
      {more ? (
        <button
          type="button"
          class={`${WAS} tw:flex-none`}
          title="Every question, in the side panel"
          onClick={() => ask.moveTo("side")}
        >
          {more} earlier
        </button>
      ) : null}
      {listed.map((turn) => {
        const key = turnKey(turn);
        return (
          <button
            key={key}
            type="button"
            class={WAS}
            aria-current={key === shown ? "true" : undefined}
            onClick={() => ask.show(turn)}
          >
            {sentence(turn.question)}
          </button>
        );
      })}
      {!shown && current ? (
        <span class={WAS} aria-current="true">
          {sentence(current)}
        </span>
      ) : null}
    </span>
  );
}

interface StepsProps {
  at: number;
  points: PlacedPoint[];
  title: string;
  onStep: (to: number) => void;
}

function Steps({ at, points, title, onStep }: StepsProps) {
  const count = points.length;
  if (!count) return null;
  return (
    <p class="aa-ask-steps tw:flex tw:items-center tw:mt-1 tw:-mb-1 tw:mr-0 tw:-ml-1.5 tw:text-muted tw:text-[.78rem]">
      <button
        type="button"
        class={ICON_BUTTON}
        aria-label="Previous point"
        onClick={() => onStep((at - 1 + count) % count)}
      >
        <Icon of={ChevronUp} alone size={16} />
      </button>
      <button type="button" class={ICON_BUTTON} aria-label="Next point" onClick={() => onStep((at + 1) % count)}>
        <Icon of={ChevronDown} alone size={16} />
      </button>
      <span class="tw:ml-1">
        Point {at + 1} of {count}
        {title ? ` · ${title}` : ""}
      </span>
    </p>
  );
}

/** A point under its line, whole; the current one is lit. */
function Note({
  point,
  indent,
  isOn,
  onOpen,
}: {
  point: PlacedPoint;
  indent: number;
  isOn: boolean;
  onOpen: () => void;
}) {
  return (
    <div style={{ ...chatStyle(), marginLeft: `calc(6px + ${indent}ch)` }}>
      <div class={`${NOTE} ${isOn ? "aa-on" : ""}`}>
        <TextContext.Provider value={null}>
          <button type="button" class={NOTE_TITLE} aria-current={isOn ? "true" : undefined} onClick={onOpen}>
            <Inlines nodes={point.title} />.
          </button>
        </TextContext.Provider>
        {point.detail.length ? (
          <div class={BODY}>
            <Markdown nodes={point.detail} look="compact" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Points that name no line, which have no line to go under. */
function Unplaced({ points }: { points: AnswerPoint[] }) {
  if (!points.length) return null;
  return (
    <ul class="tw:mt-2 tw:mb-2 tw:pl-4.5">
      {points.map((point) => (
        <li key={wordsOf(point.title)} class="tw:mb-1">
          <span class="tw:font-semibold">
            <Inlines nodes={point.title} />.
          </span>
          <div class={BODY}>
            <Markdown nodes={point.detail} look="compact" />
          </div>
        </li>
      ))}
    </ul>
  );
}

interface CodeNotesProps {
  ask: CodeAsk;
  name: string;
  file: string;
  source: string;
  viewer: Viewer | null;
  /** Whether this is the editor's main file: where an answer about no lines goes. */
  isMain: boolean;
  /** The last line of the change drawn in the file; null for none. */
  changeEnd: number | null;
  onGo: (lines: CodeLines) => void;
  onUnselect: () => void;
}

interface CodeNotes {
  /** Where its parts go: those above a change, then those below it. */
  above: Placed[];
  below: Placed[];
  /** The current point's lines. */
  lit: CodeLines | null;
  /** The lines the notes are about; null when the chat isn't in this file. */
  anchor: CodeLines | null;
  parts: ComponentChildren;
}

const NO_NOTES: CodeNotes = { above: [], below: [], lit: null, anchor: null, parts: null };

/** The lines the chat is on in this file, null when it isn't here. */
function anchorIn(ask: CodeAsk, view: AnswerView | null, file: string, isMain: boolean): CodeLines | null {
  if (!ask.isOpen || ask.place !== "code") return null;
  if (ask.shownLines) return ask.shownLines.file === file ? ask.shownLines : null;
  if (!isMain) return null;
  return { file, ...(pointsSpan(view?.shape.points ?? []) ?? { first: 1, last: 1 }) };
}

export function useCodeNotes({
  ask,
  name,
  file,
  source,
  viewer,
  isMain,
  changeEnd,
  onGo,
  onUnselect,
}: CodeNotesProps): CodeNotes {
  const lines = useMemo(() => source.split("\n"), [source]);
  const view = useAnswerView(ask, ask.shown, file, lines.length);
  const anchor = anchorIn(ask, view, file, isMain);
  const placeKey = anchor ? placeOf(anchor) : "";
  const isPaused = Boolean(ask.shown?.waiting.length);
  const points = view?.shape.points ?? [];
  const placed = anchor && !isPaused && changeEnd === null ? points.filter(isPlaced) : [];
  const [step, setStep] = useState(0);
  const at = Math.min(step, Math.max(0, placed.length - 1));
  const headHost = useHost(HOST_CLASS);
  const footHost = useHost(`${HOST_CLASS} aa-cm-foot-part`);
  const noteHosts = useMemo(
    () =>
      placed.map(() => {
        const host = document.createElement("div");
        host.className = NOTE_CLASS;
        return host;
      }),
    [view, placed.length],
  );
  const shownKey = ask.shown ? turnKey(ask.shown) : "";
  const isWorking = Boolean(ask.conversation.asking);

  useEffect(() => setStep(0), [shownKey]);
  useEffect(() => {
    if (!viewer || !anchor) return;
    viewer.unselect();
    viewer.reveal(anchor.first);
    const drawn = setTimeout(() => viewer.reveal(ask.draft ? footHost : headHost));
    return () => clearTimeout(drawn);
  }, [viewer, placeKey, shownKey, isWorking, Boolean(ask.draft)]);

  const under = useMemo(() => {
    if (!anchor) return null;
    const notes = placed.map((point, index) => ({ line: point.lines.last, host: noteHosts[index] ?? headHost }));
    const { first, last } = spanWith(anchor, placed);
    const head = ask.draft ? [] : [{ line: first - 1, host: headHost }];
    return { above: [...notes, ...head], below: [{ line: Math.max(last, changeEnd ?? 0), host: footHost }] };
  }, [placeKey, noteHosts, changeEnd, Boolean(ask.draft)]);
  const current = placed[at]?.lines;
  const lit = useMemo(() => (current ? { file, ...current } : null), [file, current]);

  if (!anchor || !under) return NO_NOTES;
  const goTo = (to: number) => {
    setStep(to);
    const next = placed[to];
    if (next) viewer?.reveal(next.lines.first);
  };
  const box = <AskBox ask={ask} name={name} file={file} onDrop={onUnselect} />;
  const words = (children: ComponentChildren) =>
    view ? (
      <AnswerWords ask={ask} view={view} onGo={onGo}>
        {children}
      </AnswerWords>
    ) : null;
  const answered = view && !isPaused;

  const head = (
    <section
      class={`${CARD} aa-ask-head-card tw:pt-2 tw:pb-2.5 tw:pl-3.5 tw:pr-2`}
      style={chatStyle()}
      aria-label={`The agent, about ${linesWords(anchor)}`}
      aria-live="polite"
    >
      <header class="tw:flex tw:items-center tw:gap-2 tw:mb-1">
        <Questions ask={ask} lines={anchor} />
        <ChatTools ask={ask} />
      </header>
      <div class="tw:pr-1.5">
        {ask.shown && isPaused ? <Paused ask={ask} turn={ask.shown} /> : null}
        {answered ? words(<Opening ask={ask} view={view} />) : null}
        {ask.shown ? null : <Underway ask={ask} hasQuestion={false} />}
        <LeftNotes ask={ask} />
      </div>
      <Steps at={at} points={placed} title={wordsOf(view?.shape.pointsTitle ?? [])} onStep={goTo} />
    </section>
  );
  const foot = (
    <section
      class={`${CARD} aa-ask-foot-card tw:pt-1 tw:px-3.5 tw:pb-3`}
      style={chatStyle()}
      aria-label={ask.draft ? `Ask about ${linesWords(anchor)}` : "More of the answer, and what to ask next"}
    >
      {ask.draft ? (
        <div class="tw:flex tw:flex-col tw:gap-2.5 tw:pt-1 tw:pb-2.5">
          <header class="tw:flex tw:items-center tw:gap-2">
            <strong class="tw:font-semibold">Ask about {linesWords(anchor)}</strong>
            <ChatTools ask={ask} />
          </header>
          <Blocked ask={ask} />
          <QuickQuestions ask={ask} />
        </div>
      ) : null}
      {answered ? (
        <div class="tw:mb-2.5 tw:[&_.aa-ask-rest>:first-child]:border-t-0">
          {words(
            <>
              <Unplaced points={points.filter((point) => !isPlaced(point))} />
              <Rest view={view} />
              <Closing ask={ask} view={view} />
            </>,
          )}
        </div>
      ) : (
        <div class="tw:pt-1.5" />
      )}
      {box}
    </section>
  );
  const notes = placed.map((point, index) => {
    const host = noteHosts[index];
    if (!host) return null;
    const indent = indentOf(lines[point.lines.last - 1] ?? "");
    return createPortal(
      words(<Note point={point} indent={indent} isOn={index === at} onOpen={() => goTo(index)} />),
      host,
    );
  });
  return {
    ...under,
    lit,
    anchor,
    parts: (
      <>
        {ask.draft ? null : createPortal(head, headHost)}
        {notes}
        {createPortal(foot, footHost)}
      </>
    ),
  };
}

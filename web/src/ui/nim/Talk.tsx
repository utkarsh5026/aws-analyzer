/**
 * Nim answering: the questions it can be asked beside a verdict or an error, and the bubble its answer comes in. The
 * words are real text, appearing one after another while its mouth moves; a second click on the question puts the
 * bubble away. Every answer is worked out from what was read (lib/nimAnswers.ts); one with an address is read when
 * it's asked, never before. `useTalk` holds the conversation, and the page places `Questions` and `Bubble`.
 */

import { useEffect, useState } from "preact/hooks";
import { Prose } from "../../blocks/actions";
import { Commands } from "../../blocks/Findings";
import type { Part } from "../../blocks/types";
import { type Mood, moodOfError } from "../../lib/nim";
import {
  commandsIn,
  moodOfAnswer,
  type NimAnswer,
  type NimAsk,
  textWords,
  wordCount,
  wordStep,
} from "../../lib/nimAnswers";
import { prefersStillness } from "../stillness";
import { useRead } from "../useRead";

/** How long the mouth goes on after the last word has begun to appear. */
const LAST_WORD_MS = 150;

const CHIP = [
  "aa-nim-ask tw:py-1 tw:px-3 tw:rounded-full tw:border tw:border-line-2 tw:bg-surface tw:text-ink tw:font-sans",
  "tw:text-[.82rem] tw:font-medium tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent-deep",
  "tw:motion-safe:[transition:border-color_.15s,background-color_.15s]",
  "tw:aria-expanded:border-accent tw:aria-expanded:bg-accent-soft tw:aria-expanded:text-accent-deep",
].join(" ");
/** The bubble goes across under Nim and the words, its tail (the `before`) under Nim. */
const BUBBLE = [
  "aa-nim-bubble-box tw:relative tw:col-span-full tw:mt-1.5 tw:py-3.5 tw:px-4.5 tw:rounded-2xl tw:border",
  "tw:border-line-2 tw:bg-surface tw:text-[.9rem] tw:leading-normal",
  "tw:before:absolute tw:before:-top-[7px] tw:before:left-[29px] tw:before:w-3 tw:before:h-3 tw:before:rotate-45",
  "tw:before:border-l tw:before:border-t tw:before:border-line-2 tw:before:bg-surface tw:before:rounded-tl-[3px]",
  "tw:motion-safe:[animation:aa-nim-puff_.25s_cubic-bezier(.2,1.2,.4,1)_backwards] tw:[transform-origin:36px_0]",
].join(" ");

export interface Talk {
  asks: NimAsk[];
  /** The question open, or null. */
  asked: NimAsk | null;
  toggle: (ask: NimAsk) => void;
  answer: NimAnswer | null;
  /** What went wrong while the answer was read. */
  error: string;
  /** Nim's mood while its bubble is open, or null to keep the page's. */
  mood: Mood | null;
  isTalking: boolean;
}

/** What tells one question from another, so that a new page's doesn't open by itself for an old one's. */
function keyOf(ask: NimAsk): string {
  return "address" in ask ? ask.address : ask.question;
}

function answerWords(answer: NimAnswer): number {
  return answer.points.reduce((count, point) => count + wordCount(point), wordCount(answer.headline));
}

/** Whether the mouth moves: from when an answer arrives until its last word has. */
function useTalking(answer: NimAnswer | null): boolean {
  const [isTalking, setTalking] = useState(false);
  useEffect(() => {
    if (!answer || prefersStillness()) return;
    const words = answerWords(answer);
    setTalking(true);
    const quiet = window.setTimeout(() => setTalking(false), words * wordStep(words) + LAST_WORD_MS);
    return () => {
      window.clearTimeout(quiet);
      setTalking(false);
    };
  }, [answer]);
  return isTalking;
}

function moodWhile(asked: NimAsk | null, answer: NimAnswer | null, error: string): Mood | null {
  if (!asked) return null;
  if (answer) return moodOfAnswer(answer);
  return error ? moodOfError(error) : "working";
}

/** The conversation about one verdict or error: which question is open, and its answer once it's known. */
export function useTalk(asks: NimAsk[]): Talk {
  const [picked, setPicked] = useState("");
  const asked = asks.find((ask) => keyOf(ask) === picked) ?? null;
  const read = useRead<NimAnswer>(asked && "address" in asked ? asked.address : null);
  const answer = asked && "answer" in asked ? asked.answer : asked ? read.data : null;
  const error = asked && "address" in asked && !read.reading ? read.error : "";
  const toggle = (ask: NimAsk) => setPicked(keyOf(ask) === picked ? "" : keyOf(ask));
  const heard = useSame(answer);
  return { asks, asked, toggle, answer, error, mood: moodWhile(asked, answer, error), isTalking: useTalking(heard) };
}

/** The first of answers that say the same: one built anew at each drawing isn't said again. */
function useSame(answer: NimAnswer | null): NimAnswer | null {
  const [kept, setKept] = useState(answer);
  const isSame = JSON.stringify(kept) === JSON.stringify(answer);
  useEffect(() => {
    if (!isSame) setKept(answer);
  });
  return isSame ? kept : answer;
}

/** The questions, a chip each, under the words they're about. */
export function Questions({ talk }: { talk: Talk }) {
  if (!talk.asks.length) return null;
  return (
    <div class="aa-nim-asks tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-2.5">
      {talk.asks.map((ask) => (
        <button
          key={ask.question}
          type="button"
          class={CHIP}
          aria-expanded={ask === talk.asked}
          onClick={() => talk.toggle(ask)}
        >
          {ask.question}
        </button>
      ))}
    </div>
  );
}

/** A sentence said word by word, `start` words after the answer's first. */
function Spoken({ parts, start }: { parts: Part[]; start: number }) {
  let place = start;
  const next = () => ({ "--aa-i": place++ });
  return (
    <>
      {parts.map((part, index) =>
        "text" in part ? (
          textWords(part.text).map((word, at) => (
            <span key={`${index}-${at}`} class="aa-word" style={next()}>
              {word}
            </span>
          ))
        ) : (
          <span key={index} class="aa-word" style={next()}>
            <Prose parts={[part]} shortCli />
          </span>
        ),
      )}
    </>
  );
}

function AnswerWords({ answer }: { answer: NimAnswer }) {
  const lines = [answer.headline, ...answer.points];
  const starts = lines.map((_, index) => lines.slice(0, index).reduce((count, line) => count + wordCount(line), 0));
  return (
    <div class="tw:flex tw:flex-col tw:gap-1.5" style={{ "--aa-word": `${wordStep(answerWords(answer))}ms` }}>
      <p class="aa-nim-says tw:m-0 tw:font-semibold tw:text-[1rem]">
        <Spoken parts={answer.headline} start={0} />
      </p>
      {answer.points.map((point, index) => (
        <div key={index} class="tw:text-muted">
          <p class="tw:m-0 tw:max-w-[88ch]">
            <Spoken parts={point} start={starts[index + 1] ?? 0} />
          </p>
          <Commands actions={commandsIn(point)} />
        </div>
      ))}
    </div>
  );
}

function BubbleWords({ talk, asked }: { talk: Talk; asked: NimAsk }) {
  if (talk.answer) return <AnswerWords key={keyOf(asked)} answer={talk.answer} />;
  if (talk.error) return <p class="aa-bad tw:m-0">{`I couldn't read that. ${talk.error}`}</p>;
  return <p class="tw:m-0 tw:text-muted">{"reading" in asked ? asked.reading : ""}</p>;
}

/** What Nim says to the question open; nothing while none is. */
export function Bubble({ talk }: { talk: Talk }) {
  if (!talk.asked) return null;
  return (
    <div class={BUBBLE}>
      <BubbleWords talk={talk} asked={talk.asked} />
    </div>
  );
}

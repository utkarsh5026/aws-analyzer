/**
 * The editor's conversation down a column, in the side panel and in the tab: every question folded to a line with its
 * answer's headline, but the one shown, which is open. The newest opens by itself as it's answered.
 */

import { useEffect, useMemo, useRef } from "preact/hooks";
import type { AgentTurn } from "../../../api/agent";
import { sentence, turnKey } from "../../../lib/agent";
import { headlineWords, shapeOf } from "../../../lib/answerShape";
import { type CodeLines, linesOfTurn } from "../../../lib/codeAsk";
import { LineNumbers } from "./parts";
import { QuietAnswer } from "./QuietAnswer";
import { LeftNotes, Start, Underway } from "./Unanswered";
import type { CodeAsk } from "./useCodeAsk";

const EARLIER = [
  "aa-ask-earlier tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:gap-x-2 tw:gap-y-px tw:w-full tw:py-2.5 tw:border-0",
  "tw:border-b tw:border-solid tw:border-line tw:[background:none] tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:[&:is(html_*)]:font-sans tw:[&:is(html_*)]:text-[.82rem] tw:[&:is(html_*)]:leading-[1.45]",
  "tw:hover:bg-paper-2 tw:px-3.5 tw:[.aa-ask-tab_&]:px-0 tw:[.aa-ask-tab_&:hover]:[background:none]",
].join(" ");
const PART = [
  "tw:py-3.5 tw:px-3.5 tw:border-b tw:border-line tw:last:border-b-0 tw:[scroll-margin-top:4px]",
  "tw:[.aa-ask-tab_&]:px-0 tw:[.aa-ask-tab_&]:py-5",
].join(" ");
const ANY_LINE = Number.POSITIVE_INFINITY;

function Earlier({ turn, onOpen }: { turn: AgentTurn; onOpen: () => void }) {
  const headline = useMemo(() => headlineWords(shapeOf(turn.answer, ANY_LINE)), [turn]);
  return (
    <button type="button" class={EARLIER} title="Open this answer" onClick={onOpen}>
      <strong class="tw:font-medium tw:truncate">{sentence(turn.question)}</strong>
      <LineNumbers lines={linesOfTurn(turn)} />
      <span class="tw:col-span-2 tw:text-muted tw:truncate">
        {turn.waiting.length ? "Waiting for your choice" : headline || "No answer"}
      </span>
    </button>
  );
}

interface ThreadProps {
  ask: CodeAsk;
  file: string;
  fileLines: number;
  isRoomy: boolean;
  /** Only the question shown: the others are listed beside it. */
  isAlone?: boolean;
  codeAt?: ((line: number) => string) | undefined;
  onGo: (lines: CodeLines) => void;
}

export function Thread({ ask, file, fileLines, isRoomy, isAlone = false, codeAt, onGo }: ThreadProps) {
  const { turns, asking, unanswered, isOpening } = ask.conversation;
  const open = useRef<HTMLDivElement>(null);
  const shown = ask.shown ? turnKey(ask.shown) : "";
  const isStarting = Boolean(ask.draft) || (!turns.length && !asking && !unanswered);
  const listed = asking ? turns.filter((turn) => !turn.waiting.length) : turns;

  useEffect(() => {
    open.current?.scrollIntoView({ block: "start" });
  }, [shown, Boolean(asking), Boolean(ask.draft), isOpening]);

  return (
    <div class="aa-ask-thread" style={{ fontSize: "var(--aa-chat-px)", lineHeight: 1.5 }}>
      {listed.map((turn) => {
        const key = turnKey(turn);
        if (key !== shown) {
          return isAlone ? null : <Earlier key={key} turn={turn} onOpen={() => ask.show(turn)} />;
        }
        return (
          <div key={key} class={PART} ref={open}>
            <QuietAnswer
              ask={ask}
              turn={turn}
              file={file}
              fileLines={fileLines}
              isRoomy={isRoomy}
              codeAt={codeAt}
              onGo={onGo}
            />
            <LeftNotes ask={ask} />
          </div>
        );
      })}
      {!ask.shown && !isStarting ? (
        <div class={PART} ref={open}>
          <Underway ask={ask} />
          <LeftNotes ask={ask} />
        </div>
      ) : null}
      {isStarting ? (
        <div class={PART} ref={open}>
          <Start ask={ask} file={file} />
        </div>
      ) : null}
    </div>
  );
}

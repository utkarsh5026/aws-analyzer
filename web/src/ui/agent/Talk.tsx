/**
 * A session's conversation in a narrow column, as the Ask drawer and the code editor's panel both show it: each
 * question with its answer, the one being worked on, a question left without an answer, what to ask next and the notes
 * a question left. `start` shows before the first question, `more` after an answer that offers nothing to ask next,
 * and `extra` under an answer's words.
 */

import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentTurn } from "../../api/agent";
import { callsByRef, canRetry, turnKey, workCalls } from "../../lib/agent";
import { queueWords, sessionAddress } from "../../lib/agentSessions";
import { artifactRequest } from "../../lib/artifacts";
import { openAgent } from "../../state";
import { LOADING } from "../look";
import { Answered } from "./Answer";
import { AskNext, type useFollowUps } from "./AskNext";
import { NoAnswer } from "./NoAnswer";
import { NOTE } from "./parts";
import type { Conversation } from "./useConversation";
import { Working } from "./Working";

/** Says there's no model to answer with, and where to set one up. */
export function NoModel() {
  return (
    <p class={NOTE}>
      The agent has no model to answer with yet.{" "}
      <button
        type="button"
        class="tw:p-0 tw:border-0 tw:[background:none] tw:text-accent-deep tw:underline tw:cursor-pointer"
        onClick={() => openAgent(sessionAddress(""))}
      >
        Set one up in the Agent tab
      </button>
    </p>
  );
}

interface TalkProps {
  conversation: Conversation;
  /** How many sessions start before this one's question, when it's queued. */
  ahead: number;
  ask: (question: string) => void;
  /** What the question being answered was asked about, as chips. */
  chips: string[];
  next: ReturnType<typeof useFollowUps>;
  onPutInBox: (question: string) => void;
  start: ComponentChildren;
  more?: ComponentChildren;
  extra?: (turn: AgentTurn) => ComponentChildren;
  /** Whether an answer offers to be made into a page. */
  canMake?: boolean;
}

export function Talk({
  conversation,
  ahead,
  ask,
  chips,
  next,
  onPutInBox,
  start,
  more,
  extra,
  canMake = true,
}: TalkProps) {
  const { setup, problem, turns, fresh, asking, watched, notes, unanswered } = conversation;
  const [picked, setPicked] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);

  useEffect(() => {
    setPicked(0);
    if (asking || turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, Boolean(asking)]);

  if (problem) return <p class={NOTE}>Couldn't open the agent: {problem}</p>;
  if (!setup || conversation.isOpening) return <p class={LOADING}>Opening the agent…</p>;
  const isReady = setup.model.ready;
  const shown = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const isEmpty = !shown.length && !asking && !unanswered;
  return (
    <div class="tw:flex tw:flex-col tw:gap-10">
      {isReady ? null : <NoModel />}
      {isEmpty ? start : null}
      {shown.map((turn) => (
        <Answered
          key={turnKey(turn)}
          turn={turn}
          calls={calls}
          watched={watched.get(turnKey(turn))}
          picked={picked}
          onCite={cite}
          onChoose={conversation.choose}
          busy={Boolean(asking)}
          fresh={fresh.has(turnKey(turn))}
          onRetry={!asking && canRetry(turn, turns) ? () => ask(turn.question) : undefined}
          onMake={!asking && canMake ? (kind) => ask(artifactRequest(kind, turn, turns)) : undefined}
        >
          {extra?.(turn)}
        </Answered>
      ))}
      {asking ? (
        <Working
          work={asking.work}
          startedAt={asking.startedAt}
          waiting={asking.isQueued ? queueWords(ahead) : ""}
          focus={chips}
          picked={picked}
          onPick={cite}
        />
      ) : null}
      {unanswered ? <NoAnswer unanswered={unanswered} onRetry={() => ask(unanswered.question)} /> : null}
      <AskNext
        questions={next.questions}
        active={next.active}
        disabled={!isReady}
        compact
        onPick={onPutInBox}
        onPoint={next.setActive}
      />
      {shown.length && !asking && !next.questions.length ? more : null}
      {notes.map((note) => (
        <p key={note} class={NOTE}>
          {note}
        </p>
      ))}
      <div ref={end} />
    </div>
  );
}

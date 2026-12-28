/**
 * The agent's card under the lines it's asked about, in the code itself: a box to ask in, then the work as it happens
 * and the answer, with the lines it names linked to the code, a change it suggests to see there, and a box to ask on.
 * It moves to the side panel with a click, where the whole conversation is.
 */

import { PanelRight, X } from "lucide-preact";
import { useCallback, useMemo, useState } from "preact/hooks";
import { sessions } from "../../../agentSessions";
import type { AgentTurn } from "../../../api/agent";
import { callsByRef, canRetry, sentence, turnKey } from "../../../lib/agent";
import { queueWords } from "../../../lib/agentSessions";
import { answerAbout, type CodeLines, isSameLines, linesWords, QUICK_QUESTIONS } from "../../../lib/codeAsk";
import { AnswerBody } from "../../agent/Answer";
import { Composer } from "../../agent/Composer";
import { AgentMark, NARROW_ANSWERS, NOTE } from "../../agent/parts";
import { NoModel } from "../../agent/Talk";
import { WorkingBody } from "../../agent/Working";
import { Icon } from "../../Icon";
import { GHOST, QUIET } from "../../look";
import { ChangeButtons, ICON_BUTTON, LinesChip, LinesLinked } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const CARD = [
  "aa-ask-card tw:max-w-[720px] tw:border tw:border-line-2 tw:rounded-[13px] tw:bg-paper",
  "tw:[box-shadow:0_8px_26px_rgb(0_0_0_/_8%)] tw:motion-safe:[animation:aa-notice-in_.2s_ease-out]",
].join(" ");
const HEAD = "tw:flex tw:items-center tw:gap-2 tw:py-2 tw:pl-3 tw:pr-2.5";
const QUESTIONS = [
  "aa-ask-quick tw:flex tw:flex-wrap tw:gap-1.5 tw:px-3 tw:pb-2.5 tw:[&_button]:py-1 tw:[&_button]:px-2.5",
  "tw:[&_button]:border tw:[&_button]:border-line-2 tw:[&_button]:rounded-full tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:.8rem_var(--sans)] tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:bg-accent-soft tw:[&_button:disabled]:opacity-50",
].join(" ");

interface AskCardProps {
  ask: CodeAsk;
  lines: CodeLines;
  fileLines: number;
  onGo: (lines: CodeLines) => void;
}

/** The answer under these lines, its citations opening the call they cite in its trail. */
function CardAnswer({ ask, turn, lines, fileLines, onGo }: AskCardProps & { turn: AgentTurn }) {
  const { conversation } = ask;
  const [picked, setPicked] = useState(0);
  const calls = useMemo(() => callsByRef(conversation.turns, []), [conversation.turns]);
  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const retry = canRetry(turn, conversation.turns) && ask.canAsk ? () => ask.ask(turn.question, lines) : undefined;
  return (
    <LinesLinked file={lines.file} fileLines={fileLines} onCite={ask.cite} onGo={onGo}>
      <AnswerBody
        turn={turn}
        calls={calls}
        watched={conversation.watched.get(turnKey(turn))}
        picked={picked}
        onCite={cite}
        onChoose={conversation.choose}
        busy={Boolean(conversation.asking)}
        fresh={conversation.fresh.has(turnKey(turn))}
        onRetry={retry}
      >
        <ChangeButtons turn={turn} ask={ask} />
      </AnswerBody>
    </LinesLinked>
  );
}

/** Why nothing can be asked here now, when nothing can. */
function Blocked({ ask }: { ask: CodeAsk }) {
  const { conversation } = ask;
  if (conversation.problem) return <p class={NOTE}>Couldn't open the agent: {conversation.problem}</p>;
  if (conversation.setup && !ask.hasModel) return <NoModel />;
  if (conversation.asking) {
    return <p class={QUIET}>The agent is answering another question about this function. Ask when it's done.</p>;
  }
  return null;
}

export function AskCard({ ask, lines, fileLines, onGo }: AskCardProps) {
  const { conversation } = ask;
  const { asking, unanswered, notes } = conversation;
  const isWorkingHere = Boolean(asking) && isSameLines(ask.askedAbout, lines);
  const isLastHere = isSameLines(ask.askedAbout, lines);
  const answer = ask.isNew ? null : answerAbout(conversation.turns, lines);
  const failed = isLastHere && !asking ? unanswered : null;
  const question = isWorkingHere ? asking?.work.question : (failed?.question ?? answer?.question);
  const ahead = sessions.value?.find((each) => each.id === ask.session)?.ahead ?? 0;

  const body = () => {
    if (isWorkingHere && asking) {
      const waiting = asking.isQueued ? queueWords(ahead) : "";
      return <WorkingBody work={asking.work} startedAt={asking.startedAt} waiting={waiting} />;
    }
    if (failed) {
      return (
        <div class="tw:flex tw:flex-col tw:items-start tw:gap-2">
          <p class={NOTE}>{failed.problem}</p>
          <button type="button" class={GHOST} onClick={() => ask.ask(failed.question, lines)}>
            Ask again
          </button>
        </div>
      );
    }
    if (answer) return <CardAnswer ask={ask} turn={answer} lines={lines} fileLines={fileLines} onGo={onGo} />;
    return null;
  };
  const shown = body();
  const isBlocked = !shown && !ask.canAsk;
  return (
    <section class={CARD} aria-label={`The agent, about ${linesWords(lines)}`} aria-live="polite">
      <header class={HEAD}>
        <AgentMark size={24} mood={isWorkingHere ? "thinking" : ""} />
        <strong class="tw:font-semibold tw:min-w-0 tw:truncate">{question ? sentence(question) : "Ask about"}</strong>
        <LinesChip lines={lines} />
        <span class="tw:ml-auto tw:flex tw:gap-0.5">
          <button
            type="button"
            class={ICON_BUTTON}
            aria-label="Move to the side panel"
            title="Move to the side panel (Ctrl I)"
            onClick={() => ask.showPanel(true)}
          >
            <Icon of={PanelRight} alone size={16} />
          </button>
          <button type="button" class={ICON_BUTTON} aria-label="Close" title="Close (Esc)" onClick={ask.close}>
            <Icon of={X} alone size={16} />
          </button>
        </span>
      </header>
      {shown ? <div class={`tw:px-4 tw:pt-1 tw:pb-3.5 ${NARROW_ANSWERS}`}>{shown}</div> : null}
      {isBlocked ? (
        <div class="tw:px-4 tw:pb-3">
          <Blocked ask={ask} />
        </div>
      ) : null}
      {shown ? null : (
        <div class={QUESTIONS}>
          {QUICK_QUESTIONS.map((each) => (
            <button
              key={each.question}
              type="button"
              disabled={!ask.canAsk}
              onClick={() => ask.ask(each.question, lines)}
            >
              {each.question}
            </button>
          ))}
        </div>
      )}
      {isLastHere && !asking
        ? notes.map((note) => (
            <p key={note} class={`${NOTE} tw:mx-3 tw:mb-2.5!`}>
              {note}
            </p>
          ))
        : null}
      <div class="aa-ask-card-box tw:px-3 tw:pb-3">
        <Composer
          busy={isWorkingHere}
          disabled={!ask.canAsk && !isWorkingHere}
          placeholder={shown ? "Ask a follow-up" : `Ask anything about ${linesWords(lines)}, @ to add a file`}
          onSend={(text) => ask.ask(text, lines)}
          onStop={conversation.stop}
          files={ask.files}
        />
      </div>
    </section>
  );
}

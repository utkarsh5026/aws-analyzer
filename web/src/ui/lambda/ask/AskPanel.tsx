/**
 * The agent beside the code in the full-window editor: the same conversation as the cards in the code and the page's
 * Ask drawer, with the lines selected going with each question until they're taken off. The lines an answer names are
 * links into the code, and a change it suggests shows there.
 */

import { Plus, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { sessions } from "../../../agentSessions";
import type { AgentTurn } from "../../../api/agent";
import { type CodeLines, chipWords, fileName, linesOfTurn, linesWords, QUICK_QUESTIONS } from "../../../lib/codeAsk";
import { mentionWords } from "../../../lib/mentions";
import { useFollowUps } from "../../agent/AskNext";
import { Composer } from "../../agent/Composer";
import { AgentMark, NARROW_ANSWERS } from "../../agent/parts";
import { Talk } from "../../agent/Talk";
import { Icon } from "../../Icon";
import { GHOST, QUIET } from "../../look";
import { ChangeButtons, ICON_BUTTON, LinesChip, LinesLinked } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const PANEL = [
  "aa-ask-panel tw:flex tw:flex-col tw:flex-none tw:w-[392px] tw:min-h-0 tw:border-l tw:border-line tw:bg-paper",
  "tw:motion-safe:[animation:aa-notice-in_.2s_ease-out]",
].join(" ");
const HEAD = "tw:flex tw:items-center tw:gap-2 tw:py-2 tw:pr-2.5 tw:pl-3.5 tw:border-b tw:border-line";
const BODY = [
  "aa-ask-panel-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:py-4 tw:px-4 tw:[scrollbar-width:thin]",
  NARROW_ANSWERS,
].join(" ");

interface AskPanelProps {
  ask: CodeAsk;
  name: string;
  file: string;
  fileLines: number;
  onGo: (lines: CodeLines) => void;
  onUnselect: () => void;
}

/** What to ask before the first question. */
function Start({ ask, file, about }: { ask: CodeAsk; file: string; about: CodeLines | null }) {
  return (
    <div class="tw:flex tw:flex-col tw:items-start tw:gap-3">
      <p class="tw:m-0 tw:text-muted">
        {about
          ? `Ask about ${linesWords(about)}, or anything else in ${fileName(file)}.`
          : `Select some lines and ask about them, or ask about the whole of ${fileName(file)}.`}
      </p>
      <span class="tw:flex tw:flex-wrap tw:gap-1.5">
        {QUICK_QUESTIONS.map(({ question }) => (
          <button
            key={question}
            type="button"
            class={GHOST}
            disabled={!ask.canAsk}
            onClick={() => ask.ask(question, about)}
          >
            {question}
          </button>
        ))}
      </span>
    </div>
  );
}

export function AskPanel({ ask, name, file, fileLines, onGo, onUnselect }: AskPanelProps) {
  const { conversation, session, selected } = ask;
  const { asking, turns } = conversation;
  const next = useFollowUps(turns, Boolean(asking));
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const ahead = sessions.value?.find((each) => each.id === session)?.ahead ?? 0;
  const changes = (turn: AgentTurn) => <ChangeButtons turn={turn} ask={ask} />;
  const newest = turns.at(-1);
  const linked = (newest && linesOfTurn(newest)?.file) || file;
  return (
    <aside class={PANEL} aria-label="Ask the agent">
      <header class={HEAD}>
        <AgentMark size={24} mood={asking ? "thinking" : ""} />
        <strong class="tw:font-semibold">Ask the agent</strong>
        <span class="tw:ml-auto tw:flex tw:gap-0.5">
          <button
            type="button"
            class={ICON_BUTTON}
            aria-label="New session"
            title="New session"
            disabled={!session}
            onClick={ask.startAgain}
          >
            <Icon of={Plus} alone size={16} />
          </button>
          <button
            type="button"
            class={ICON_BUTTON}
            aria-label="Close the panel"
            title="Close (Esc)"
            onClick={() => ask.showPanel(false)}
          >
            <Icon of={X} alone size={16} />
          </button>
        </span>
      </header>
      <div class={BODY}>
        <LinesLinked file={linked} fileLines={fileLines} onCite={ask.cite} onGo={onGo}>
          <Talk
            key={session}
            conversation={conversation}
            ahead={ahead}
            ask={(question) => ask.ask(question, selected)}
            chips={[ask.askedAbout ? chipWords(ask.askedAbout) : fileName(file), ...ask.askedWith.map(mentionWords)]}
            next={next}
            onPutInBox={(text) => setSeed((now) => ({ text, times: (now?.times ?? 0) + 1 }))}
            start={<Start ask={ask} file={file} about={selected} />}
            extra={changes}
            canMake={false}
          />
        </LinesLinked>
      </div>
      <div class="aa-ask-panel-box tw:flex tw:flex-col tw:gap-2 tw:p-3 tw:border-t tw:border-line">
        <p class={`${QUIET} tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0`}>
          <span>Asks about</span>
          {selected ? <LinesChip lines={selected} onClear={onUnselect} /> : <span>{fileName(file)}</span>}
        </p>
        <Composer
          key={session}
          busy={Boolean(asking)}
          disabled={!ask.canAsk && !asking}
          commands={conversation.setup?.commands ?? []}
          scope={{ service: "lambda_functions", target: name }}
          placeholder={`Ask about ${selected ? linesWords(selected) : fileName(file)}, @ to add a file`}
          onSend={(text) => ask.ask(text, selected)}
          onStop={conversation.stop}
          files={ask.files}
          seed={seed}
          followUps={next.questions}
          active={next.active}
          onActive={next.setActive}
        />
      </div>
    </aside>
  );
}

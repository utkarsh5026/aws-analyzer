/**
 * The chat as a tab of the editor, with room to read: a column of text no wider than reads well, each point with what
 * it says in full. Beside the code it's half the editor; given the whole of it, the questions are listed at its left
 * and each point shows its line of code.
 */

import { sentence, turnKey } from "../../../lib/agent";
import { type CodeLines, chipWords, fileName, linesOfTurn } from "../../../lib/codeAsk";
import { codeChat } from "../../../state";
import { AskBox } from "./AskBox";
import type { ChatProps } from "./AskPanel";
import { chatStyle } from "./ChatTools";
import { Thread } from "./Thread";
import type { CodeAsk } from "./useCodeAsk";

const TAB = "aa-ask-tab tw:flex tw:h-full tw:min-w-0 tw:min-h-0 tw:bg-surface";
const QUESTIONS = [
  "aa-ask-questions tw:flex tw:flex-col tw:flex-none tw:w-[230px] tw:py-4 tw:px-2 tw:border-r tw:border-line",
  "tw:overflow-y-auto tw:[scrollbar-width:thin] tw:[@media(max-width:1000px)]:hidden",
].join(" ");
const QUESTION = [
  "tw:flex-none tw:w-full tw:py-2 tw:px-2.5 tw:border-0 tw:rounded-lg tw:[background:none] tw:text-left tw:text-muted",
  "tw:[font:.8rem/1.4_var(--sans)] tw:cursor-pointer tw:hover:bg-paper tw:[&[aria-current='true']]:bg-accent-soft",
].join(" ");
const COLUMN = "tw:w-full tw:max-w-[680px] tw:mx-auto";

function Questions({ ask, file }: { ask: CodeAsk; file: string }) {
  const { turns, asking } = ask.conversation;
  const shown = ask.shown ? turnKey(ask.shown) : "";
  const about = (lines: CodeLines | null) => (lines ? chipWords(lines) : fileName(file));
  return (
    <nav class={QUESTIONS} aria-label="Questions">
      {turns.map((turn) => {
        const key = turnKey(turn);
        return (
          <button
            key={key}
            type="button"
            class={QUESTION}
            aria-current={key === shown ? "true" : undefined}
            onClick={() => ask.show(turn)}
          >
            <strong class="tw:block tw:font-medium tw:text-ink">{sentence(turn.question)}</strong>
            {about(linesOfTurn(turn))}
          </button>
        );
      })}
      {asking ? (
        <p class="tw:m-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:bg-accent-soft tw:text-muted tw:[font:.8rem/1.4_var(--sans)]">
          <strong class="tw:block tw:font-medium tw:text-ink">{sentence(asking.work.question)}</strong>
          being answered
        </p>
      ) : null}
    </nav>
  );
}

export function AskTab({ ask, name, file, source, onGo, onUnselect }: ChatProps) {
  const { isWhole } = codeChat.value;
  const lines = source.split("\n");
  const shownFile = ask.shown ? (linesOfTurn(ask.shown)?.file ?? file) : file;
  const codeAt = isWhole && shownFile === file ? (line: number) => lines[line - 1] ?? "" : undefined;
  return (
    <section class={TAB} style={chatStyle()} aria-label="Ask the agent">
      {isWhole && ask.conversation.turns.length ? <Questions ask={ask} file={file} /> : null}
      <div class="tw:flex tw:flex-col tw:flex-1 tw:min-w-0">
        <div class="aa-ask-tab-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:px-7 tw:[scrollbar-width:thin]">
          <div class={COLUMN}>
            <Thread
              ask={ask}
              file={file}
              fileLines={lines.length}
              isRoomy
              isAlone={isWhole}
              codeAt={codeAt}
              onGo={onGo}
            />
          </div>
        </div>
        <div class="tw:flex-none tw:pt-2.5 tw:px-7 tw:pb-4 tw:border-t tw:border-line">
          <div class={COLUMN}>
            <AskBox ask={ask} name={name} file={file} onDrop={onUnselect} />
          </div>
        </div>
      </div>
    </section>
  );
}

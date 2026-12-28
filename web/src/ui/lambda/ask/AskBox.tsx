/**
 * Where a question is typed in the editor's chat: one low line that starts with the lines it goes with ('19–22', with
 * a ✕ to leave them out), taking / commands and @ files as the agent's own box does.
 */

import { X } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import { fileName, linesWords } from "../../../lib/codeAsk";
import { Composer } from "../../agent/Composer";
import { Icon } from "../../Icon";
import { LineNumbers } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const CLEAR = "tw:grid tw:p-0 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-ink";

interface AskBoxProps {
  ask: CodeAsk;
  name: string;
  file: string;
  /** Leaves the lines out of the next question. */
  onDrop: () => void;
}

export function AskBox({ ask, name, file, onDrop }: AskBoxProps) {
  const { conversation, lines } = ask;
  const box = useRef<HTMLDivElement>(null);
  const focused = useRef(0);
  const isAsking = Boolean(conversation.asking);

  useEffect(() => {
    if (!ask.canAsk || focused.current === ask.focusTimes) return;
    focused.current = ask.focusTimes;
    box.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [ask.focusTimes, ask.canAsk]);

  const about = lines ? linesWords(lines) : fileName(file);
  const isFollowUp = Boolean(ask.shown);
  return (
    <div class="aa-ask-box" ref={box}>
      <Composer
        key={ask.session}
        compact
        lead={
          lines ? (
            <span class="tw:inline-flex tw:items-center tw:gap-1">
              <LineNumbers lines={lines} />
              <button type="button" class={CLEAR} aria-label="Ask without these lines" onClick={onDrop}>
                <Icon of={X} alone size={12} />
              </button>
            </span>
          ) : null
        }
        busy={isAsking}
        disabled={!ask.canAsk && !isAsking}
        commands={conversation.setup?.commands ?? []}
        scope={{ service: "lambda_functions", target: name }}
        placeholder={isFollowUp ? "Ask a follow-up" : `Ask about ${about}, @ to add a file`}
        onSend={(text) => ask.ask(text, lines)}
        onStop={conversation.stop}
        files={ask.files}
      />
    </div>
  );
}

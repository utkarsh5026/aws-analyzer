/**
 * What the editor's chat and its toolbar share: the numbers of some lines, the toolbar under a
 * selection, an answer's words with the lines they name as links into the code, and the button that shows a suggested
 * change there.
 */

import { FileDiff } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { AgentTurn } from "../../../api/agent";
import { TextContext } from "../../../blocks/Markdown";
import { type CodeLines, type LineRange, linesNamed, linesWords, QUICK_QUESTIONS } from "../../../lib/codeAsk";
import { AgentMark } from "../../agent/parts";
import { Icon } from "../../Icon";
import type { CodeAsk } from "./useCodeAsk";

const BAR = [
  "aa-ask-bar tw:flex tw:items-center tw:gap-px tw:p-1 tw:border tw:border-line-2 tw:rounded-[11px] tw:bg-surface",
  "tw:[box-shadow:0_10px_30px_rgb(0_0_0_/_16%)] tw:whitespace-nowrap",
  "tw:motion-safe:[animation:aa-notice-in_.16s_ease-out]",
].join(" ");
const BAR_BUTTON = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:h-8 tw:px-2.5 tw:border-0 tw:rounded-lg tw:[font:.82rem_var(--sans)]",
  "tw:cursor-pointer",
].join(" ");
const BAR_MAIN = "tw:mr-1 tw:bg-accent tw:text-surface tw:font-semibold tw:hover:bg-accent-deep";
const BAR_OTHER = "tw:[background:none] tw:text-ink tw:hover:bg-accent-soft";
const BAR_KEY =
  "tw:py-0 tw:px-[5px] tw:border tw:border-current tw:rounded-sm tw:opacity-75 tw:[font:.7rem_var(--mono)]";
const LINE_LINK = [
  "aa-line-link tw:py-0 tw:px-1.5 tw:border-0 tw:rounded-[5px] tw:[background:none] tw:text-ink tw:underline tw:underline-offset-3",
  "tw:[font:inherit] tw:[font-size:.94em] tw:cursor-pointer tw:hover:bg-accent tw:hover:text-surface",
].join(" ");
export const MAIN_BUTTON = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:h-8 tw:px-3 tw:border tw:border-accent tw:rounded-lg tw:bg-accent",
  "tw:text-surface tw:[font:600_.83rem_var(--sans)] tw:cursor-pointer tw:hover:bg-accent-deep",
].join(" ");
export const ICON_BUTTON = [
  "tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border-0 tw:rounded-md tw:[background:none] tw:text-muted",
  "tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink tw:disabled:opacity-40 tw:disabled:cursor-default",
].join(" ");

const LINE_NUMBERS = "aa-ask-number tw:text-muted tw:whitespace-nowrap tw:[font:.76rem/1.65_var(--mono)]";

/** '22' or '19–23', quietly; nothing for a question or a point about no lines. */
export function LineNumbers({ lines }: { lines: LineRange | null }) {
  if (!lines) return <span class={LINE_NUMBERS} />;
  const { first, last } = lines;
  return (
    <span class={LINE_NUMBERS} title={linesWords(lines)}>
      {last > first ? `${first}–${last}` : first}
    </span>
  );
}

/** The toolbar under a selection: ask anything, or one of the questions asked most. */
export function AskBar({
  disabled = false,
  hasKey = true,
  onAsk,
  onOpen,
}: {
  disabled?: boolean;
  /** Whether Ctrl K does the same here. */
  hasKey?: boolean;
  onAsk: (question: string) => void;
  onOpen: () => void;
}) {
  return (
    <div class={BAR} role="toolbar" aria-label="Ask the agent about the selected lines">
      <button type="button" class={`${BAR_BUTTON} ${BAR_MAIN}`} onClick={onOpen}>
        <AgentMark size={20} />
        Ask {hasKey ? <kbd class={BAR_KEY}>Ctrl K</kbd> : null}
      </button>
      {QUICK_QUESTIONS.map(({ label, question }) => (
        <button
          key={question}
          type="button"
          class={`${BAR_BUTTON} ${BAR_OTHER}`}
          disabled={disabled}
          onClick={() => onAsk(question)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Draws the lines an answer names in `file` as links: pointing at one lights it in the code, a click goes there. */
export function LinesLinked({
  file,
  fileLines,
  onCite,
  onGo,
  children,
}: {
  file: string;
  fileLines: number;
  onCite: (lines: CodeLines | null) => void;
  onGo: (lines: CodeLines) => void;
  children: ComponentChildren;
}) {
  const draw = useMemo(
    () => (text: string) =>
      linesNamed(text, fileLines).map((piece, index) => {
        if (!piece.lines) return piece.text;
        const lines = { file, ...piece.lines };
        return (
          <button
            key={index}
            type="button"
            class={LINE_LINK}
            onPointerEnter={() => onCite(lines)}
            onPointerLeave={() => onCite(null)}
            onClick={() => onGo(lines)}
          >
            {piece.text}
          </button>
        );
      }),
    [file, fileLines, onCite, onGo],
  );
  return <TextContext.Provider value={draw}>{children}</TextContext.Provider>;
}

/** Shows each change an answer suggests in the code, one at a time. */
export function ChangeButtons({ turn, ask }: { turn: AgentTurn; ask: CodeAsk }) {
  const changes = turn.suggested ?? [];
  if (!changes.length) return null;
  return (
    <>
      {changes.map((change) => {
        const isShown = ask.change === change;
        const where = changes.length > 1 ? ` (line ${change.start})` : "";
        return (
          <button
            key={`${change.file}:${change.start}`}
            type="button"
            class={MAIN_BUTTON}
            aria-pressed={isShown}
            onClick={() => ask.showChange(isShown ? null : change)}
          >
            <Icon of={FileDiff} />
            {isShown ? "Hide the change" : `Show the change${where}`}
          </button>
        );
      })}
    </>
  );
}

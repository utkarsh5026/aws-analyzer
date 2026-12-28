/**
 * What the editor's card, its panel and its toolbar share: the chip that names some lines, the toolbar under a
 * selection, an answer's words with the lines they name as links into the code, and the button that shows a suggested
 * change there.
 */

import { Code2, FileDiff, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { AgentTurn } from "../../../api/agent";
import { TextContext } from "../../../blocks/Markdown";
import { type CodeLines, chipWords, linesNamed, QUICK_QUESTIONS } from "../../../lib/codeAsk";
import { AgentMark } from "../../agent/parts";
import { Icon } from "../../Icon";
import type { CodeAsk } from "./useCodeAsk";

const LINES_CHIP = [
  "aa-code-lines tw:inline-flex tw:items-center tw:gap-1.5 tw:py-px tw:px-2 tw:border tw:border-line-2 tw:rounded-[7px]",
  "tw:bg-surface tw:text-ink tw:[font:.76rem/1.7_var(--mono)] tw:whitespace-nowrap",
].join(" ");
const CHIP_CLEAR = "tw:grid tw:p-0 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-ink";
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

/** 'etl.py 19–23', with a ✕ when it can be left out. */
export function LinesChip({ lines, onClear }: { lines: CodeLines; onClear?: () => void }) {
  return (
    <span class={LINES_CHIP} title={lines.file}>
      <Icon of={Code2} size={13} />
      {chipWords(lines)}
      {onClear ? (
        <button type="button" class={CHIP_CLEAR} aria-label="Ask without these lines" onClick={onClear}>
          <Icon of={X} alone size={12} />
        </button>
      ) : null}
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
    <p class="aa-ask-changes tw:flex tw:flex-wrap tw:gap-2 tw:mt-4 tw:mb-0">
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
            {isShown ? "Hide the change" : `Show the change in the code${where}`}
          </button>
        );
      })}
    </p>
  );
}

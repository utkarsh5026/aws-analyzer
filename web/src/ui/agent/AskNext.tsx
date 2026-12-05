/**
 * The questions the agent offers to ask next, under its latest answer: a row each, the one picked tinted (it's the
 * one the empty box shows in grey). A click puts the question in the box, not sending it, so it can be changed
 * first. `compact` is the Ask drawer's: shorter rows, each on one line, the whole question on pointing.
 */

import { CornerDownRight } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { AgentTurn } from "../../api/agent";
import { followUpsOf } from "../../lib/followUps";
import { Icon } from "../Icon";

const HEADING = [
  "aa-ag-next-head tw:flex tw:items-baseline tw:gap-2.5 tw:m-0 tw:pb-1.5 tw:border-0 tw:border-b tw:border-solid tw:border-line",
  "tw:text-muted tw:text-[.74rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.05em]",
].join(" ");
const ABOUT = "tw:normal-case tw:font-normal tw:[letter-spacing:0] tw:text-[.78rem]";
const ROW = [
  "aa-ag-follow tw:flex tw:items-baseline tw:gap-2 tw:w-full tw:py-2.5 tw:px-1.5 tw:text-left tw:border-0",
  "tw:border-b tw:border-solid tw:border-line tw:[background:none] tw:cursor-pointer tw:text-ink",
  "tw:[&:is(html_*)]:[font:inherit] tw:[&.aa-active]:bg-accent-soft tw:hover:bg-accent-soft",
  "tw:disabled:cursor-default tw:disabled:opacity-50 tw:[transition:background-color_.12s]",
  "tw:motion-reduce:[transition:none] tw:[.aa-compact_&]:py-2 tw:[.aa-compact_&]:items-center",
  "tw:[&_svg]:text-muted tw:[&_svg]:flex-none",
].join(" ");
const QUESTION = "tw:flex-1 tw:min-w-0 tw:text-[.95rem] tw:[.aa-compact_&]:text-[.88rem] tw:[.aa-compact_&]:truncate";

/**
 * The latest answer's questions to ask next and the one picked, shared by the rows and the box: the first again
 * whenever another answer offers new ones.
 */
export function useFollowUps(turns: AgentTurn[], isBusy: boolean) {
  const questions = followUpsOf(turns, isBusy);
  const [active, setActive] = useState(0);
  const key = questions.join("\n");
  useEffect(() => setActive(0), [key]);
  return { questions, active, setActive };
}

export function AskNext({
  questions,
  active,
  disabled = false,
  compact = false,
  onPick,
  onPoint,
}: {
  questions: string[];
  /** The one picked: the empty box shows it in grey. */
  active: number;
  disabled?: boolean;
  compact?: boolean;
  /** Puts the question in the box. */
  onPick: (question: string) => void;
  onPoint: (index: number) => void;
}) {
  if (!questions.length) return null;
  return (
    <section class={`aa-ag-asknext${compact ? " aa-compact" : ""}`} aria-label="Ask next">
      <h3 class={HEADING}>
        Ask next
        {compact ? null : <span class={ABOUT}>from this conversation · a click puts it in the box</span>}
      </h3>
      {questions.map((question, index) => (
        <button
          key={question}
          type="button"
          class={`${ROW}${index === active ? " aa-active" : ""}`}
          title={compact ? question : undefined}
          disabled={disabled}
          onClick={() => onPick(question)}
          onMouseEnter={() => onPoint(index)}
          onFocus={() => onPoint(index)}
        >
          <Icon of={CornerDownRight} size={14} />
          <span class={QUESTION}>{question}</span>
        </button>
      ))}
    </section>
  );
}

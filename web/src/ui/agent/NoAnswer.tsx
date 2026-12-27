/** A question that ended without an answer (stopped before its turn came, or its agent couldn't start), and why. */

import { RotateCcw } from "lucide-preact";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { Asked } from "./Answer";
import { NOTE } from "./parts";
import type { Unanswered } from "./useConversation";

export function NoAnswer({ unanswered, onRetry }: { unanswered: Unanswered; onRetry: () => void }) {
  return (
    <article class="aa-ag-unanswered tw:flex tw:flex-col tw:items-start tw:gap-3">
      <Asked question={unanswered.question} command="" />
      <p class={NOTE}>{unanswered.problem}</p>
      <button type="button" class={GHOST} onClick={onRetry}>
        <Icon of={RotateCcw} /> Ask again
      </button>
    </article>
  );
}

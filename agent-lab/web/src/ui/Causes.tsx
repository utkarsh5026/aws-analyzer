import type { Cause } from "../api";
import { blameLine, byCause, byOwner, CAUSES, OWNERS } from "../causes";
import { type Item, VERDICTS } from "../test";

/** A question's number, to open it. */
export function QuestionChip(props: { number: number; tone: string; label: string; onOpen: (number: number) => void }) {
  const { number, tone, label, onOpen } = props;
  return (
    <button
      type="button"
      class={`chip ${tone}`}
      title={`Question ${number}: ${label}`}
      aria-label={`Open question ${number}, ${label}`}
      onClick={() => onOpen(number)}
    >
      {number}
    </button>
  );
}

interface CausesProps {
  items: Item[];
  picked: Cause | null;
  onPick: (cause: Cause | null) => void;
  onOpen: (number: number) => void;
}

/** Why the answers that aren't right went wrong: whose doing, then each cause with its questions and what to do. */
export function Causes({ items, picked, onPick, onOpen }: CausesProps) {
  const causes = byCause(items);
  const owners = byOwner(items);
  if (!causes.length) return null;
  return (
    <section class="causes">
      <h2>Why answers went wrong</h2>
      <p>
        {blameLine(items)}{" "}
        <span class="small">
          Worked out by comparing values in the facts, the tools' results and the answer. No model decides it.
        </span>
      </p>
      {owners.length > 1 && (
        <div class="owners" aria-hidden="true">
          {owners.map(({ owner, count }) => (
            <span key={owner} class={`owner-${owner}`} style={{ flexGrow: count }}>
              {OWNERS[owner].name} <b>{count}</b>
            </span>
          ))}
        </div>
      )}
      <ul>
        {causes.map(({ cause, items: found }) => {
          const { label, owner, next } = CAUSES[cause];
          const isPicked = picked === cause;
          return (
            <li key={cause} class={`owner-${owner}`}>
              <button
                type="button"
                class="cause"
                aria-pressed={isPicked}
                title={isPicked ? "Show every question again" : "Show only these questions"}
                onClick={() => onPick(isPicked ? null : cause)}
              >
                <b>{found.length}</b> {label}
              </button>
              <span class="cause-next">{next}</span>
              <span class="chips">
                {found.map(({ question, mark }) => {
                  const { tone, label: verdict } = VERDICTS[mark?.verdict ?? "unsure"];
                  return (
                    <QuestionChip
                      key={question.number}
                      number={question.number}
                      tone={`tone-${tone}`}
                      label={verdict.toLowerCase()}
                      onOpen={onOpen}
                    />
                  );
                })}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * What the editor's chat shows where there's no answer: what to ask about the lines picked, the question being worked
 * on, one that ended without an answer, or why nothing can be asked.
 */

import { sessions } from "../../../agentSessions";
import { sentence } from "../../../lib/agent";
import { queueWords } from "../../../lib/agentSessions";
import { fileName, linesWords, QUICK_QUESTIONS } from "../../../lib/codeAsk";
import { mentionWords } from "../../../lib/mentions";
import { NOTE } from "../../agent/parts";
import { NoModel } from "../../agent/Talk";
import { WorkingBody } from "../../agent/Working";
import { GHOST, LOADING } from "../../look";
import { LineNumbers } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

/** The questions asked most, about the lines the next one goes with. */
export function QuickQuestions({ ask }: { ask: CodeAsk }) {
  return (
    <span class="aa-ask-quick tw:flex tw:flex-wrap tw:gap-1.5">
      {QUICK_QUESTIONS.map(({ question }) => (
        <button
          key={question}
          type="button"
          class={GHOST}
          disabled={!ask.canAsk}
          onClick={() => ask.ask(question, ask.lines)}
        >
          {question}
        </button>
      ))}
    </span>
  );
}

/** Why nothing can be asked now; null when something can. */
export function Blocked({ ask }: { ask: CodeAsk }) {
  const { problem, setup, isOpening, asking } = ask.conversation;
  if (problem) return <p class={NOTE}>Couldn't open the agent: {problem}</p>;
  if (!setup || isOpening) return <p class={`${LOADING} tw:m-0`}>Opening the agent…</p>;
  if (!ask.hasModel) return <NoModel />;
  if (ask.draft && asking) {
    return (
      <p class="tw:m-0 tw:text-muted">
        The agent is answering another question about this function. Ask when it's done.
      </p>
    );
  }
  return null;
}

/** Before a question about some lines, or about the file. */
export function Start({ ask, file }: { ask: CodeAsk; file: string }) {
  const { lines } = ask;
  return (
    <div class="aa-ask-start tw:flex tw:flex-col tw:items-start tw:gap-2.5">
      <Blocked ask={ask} />
      <p class="tw:m-0 tw:text-muted">
        {lines
          ? `Ask about ${linesWords(lines)}, or anything else in ${fileName(file)}.`
          : `Select some lines and ask about them, or ask about the whole of ${fileName(file)}.`}
      </p>
      <QuickQuestions ask={ask} />
    </div>
  );
}

/** The question being worked on, live, or the one that ended without an answer; null for neither. */
export function Underway({ ask, hasQuestion = true }: { ask: CodeAsk; hasQuestion?: boolean }) {
  const { asking, unanswered } = ask.conversation;
  const question = asking?.work.question ?? unanswered?.question;
  if (!asking && !unanswered) return null;
  const ahead = sessions.value?.find((each) => each.id === ask.session)?.ahead ?? 0;
  return (
    <section class="aa-ask-underway" aria-live="polite">
      {hasQuestion && question ? (
        <p class="aa-ask-question tw:flex tw:items-baseline tw:gap-2 tw:mt-0 tw:mb-1.5 tw:text-muted tw:text-[.82rem]">
          <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{sentence(question)}</span>
          <span class="tw:ml-auto">
            <LineNumbers lines={ask.askedAbout} />
          </span>
        </p>
      ) : null}
      {asking && ask.askedWith.length ? (
        <p class="tw:mt-0 tw:mb-1.5 tw:text-muted tw:text-[.82rem]">
          With {ask.askedWith.map(mentionWords).join(", ")}
        </p>
      ) : null}
      {asking ? (
        <WorkingBody
          work={asking.work}
          startedAt={asking.startedAt}
          waiting={asking.isQueued ? queueWords(ahead) : ""}
        />
      ) : null}
      {!asking && unanswered ? (
        <div class="tw:flex tw:flex-col tw:items-start tw:gap-2">
          <p class={NOTE}>{unanswered.problem}</p>
          <button
            type="button"
            class={GHOST}
            disabled={!ask.canAsk}
            onClick={() => ask.ask(unanswered.question, ask.askedAbout)}
          >
            Ask again
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** What a question left to say (it was stopped, a page couldn't be made). */
export function LeftNotes({ ask }: { ask: CodeAsk }) {
  return (
    <>
      {ask.conversation.notes.map((note) => (
        <p key={note} class={`${NOTE} tw:mt-2.5!`}>
          {note}
        </p>
      ))}
    </>
  );
}

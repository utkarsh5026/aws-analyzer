/**
 * The Chat page before the first question: whose documents it asks, the question box, and questions that suit any
 * documents. The earlier chats are behind History.
 */

import type { ComponentChildren } from "preact";
import type { ChatChoices, KbChoice } from "../../api/chat";
import { FIRST_QUESTIONS } from "../../lib/chat";
import { Nothing } from "../nim/Said";

const START =
  "aa-chat-empty tw:flex tw:flex-col tw:w-full tw:max-w-[var(--chat-width)] tw:mx-auto tw:pt-[9vh] tw:pb-10";
const TITLE = [
  "tw:m-0 tw:text-[1.7rem] tw:leading-[1.25] tw:font-semibold tw:tracking-[-.015em]",
  "tw:text-center tw:[overflow-wrap:anywhere]",
].join(" ");
const ABOUT = "tw:mt-2 tw:mb-0 tw:mx-auto tw:max-w-[56ch] tw:text-center tw:text-muted";
const FIRST = [
  "aa-chat-first tw:py-1.5 tw:px-3.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-transparent tw:font-sans",
  "tw:text-[.86rem] tw:text-ink tw:cursor-pointer tw:hover:border-accent tw:hover:bg-surface",
].join(" ");
export function Start({
  choices,
  kb,
  heading: Heading,
  composer,
  notes,
  onAsk,
}: {
  choices: ChatChoices | null;
  kb: KbChoice | undefined;
  /** "h2" on a page that has a title of its own. */
  heading: "h1" | "h2";
  composer: ComponentChildren;
  /** What went wrong, if anything, under the box. */
  notes: ComponentChildren;
  onAsk: (question: string) => void;
}) {
  if (choices && !choices.kbs.length) {
    return (
      <section class={START}>
        {notes}
        <Nothing mood="empty">
          There are no knowledge bases in {choices.region || "this region"}. They're regional: start aws-analyzer serve
          with --region to look in another.
        </Nothing>
      </section>
    );
  }
  return (
    <section class={START}>
      <Heading class={TITLE}>{kb ? `Ask ${kb.name} a question` : "Ask a knowledge base a question"}</Heading>
      <p class={ABOUT}>
        {kb?.description ? `${kb.description.replace(/\.$/, "")}. ` : ""}
        Answers come from its documents, and link to the passages they cite.
      </p>
      <div class="tw:mt-7">{composer}</div>
      {kb ? (
        <div class="tw:flex tw:flex-wrap tw:justify-center tw:gap-2 tw:mt-4">
          {FIRST_QUESTIONS.map((question) => (
            <button key={question} type="button" class={FIRST} onClick={() => onAsk(question)}>
              {question}
            </button>
          ))}
        </div>
      ) : null}
      {notes ? <div class="tw:mt-5">{notes}</div> : null}
    </section>
  );
}

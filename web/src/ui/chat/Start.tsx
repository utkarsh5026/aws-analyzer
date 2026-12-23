/**
 * The Chat page before the first question: whose documents it asks, the question box, questions that suit any
 * documents, and the earlier conversations to go back to.
 */

import { ChevronRight, MessageCircle } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { ChatChoices, KbChoice } from "../../api/chat";
import { changedAgo } from "../../lib/ago";
import { CHAT_HOURS, FIRST_QUESTIONS, type KeptChat } from "../../lib/chat";
import { Icon } from "../Icon";
import { Nothing } from "../nim/Said";
import { Scene } from "../scenes/Scene";

const START = "aa-chat-empty tw:flex tw:flex-col tw:w-full tw:max-w-[720px] tw:mx-auto tw:pt-10 tw:pb-10";
const TITLE = [
  "tw:mt-4 tw:mb-0 tw:mx-0 tw:text-[1.7rem] tw:leading-[1.25] tw:font-semibold tw:tracking-[-.015em]",
  "tw:text-center tw:[overflow-wrap:anywhere]",
].join(" ");
const ABOUT = "tw:mt-2 tw:mb-0 tw:mx-auto tw:max-w-[56ch] tw:text-center tw:text-muted";
const FIRST = [
  "aa-chat-first tw:py-1.5 tw:px-3.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-transparent tw:font-sans",
  "tw:text-[.86rem] tw:text-ink tw:cursor-pointer tw:hover:border-accent tw:hover:bg-surface",
].join(" ");
const EARLIER_HEAD = [
  "tw:flex tw:items-baseline tw:gap-2 tw:mt-10 tw:mb-1 tw:mx-0 tw:text-[.86rem] tw:font-semibold",
  "tw:[&_span]:font-normal tw:[&_span]:text-muted tw:[&_span]:text-[.8rem]",
].join(" ");
const ROW = [
  "aa-chat-earlier tw:flex tw:items-center tw:gap-2.5 tw:w-full tw:py-2.5 tw:px-2 tw:border-0 tw:border-t",
  "tw:border-line tw:[background:none] tw:font-sans tw:text-left tw:text-ink tw:cursor-pointer",
  "tw:hover:bg-paper-2/60",
].join(" ");

function Earlier({ chats, onOpen }: { chats: KeptChat[]; onOpen: (chat: KeptChat) => void }) {
  if (!chats.length) return null;
  return (
    <section aria-label="Earlier conversations">
      <h2 class={EARLIER_HEAD}>
        Pick up where you left off <span>kept for {CHAT_HOURS} hours, while the server runs</span>
      </h2>
      {chats.map((chat) => (
        <button key={chat.id} type="button" class={ROW} onClick={() => onOpen(chat)}>
          <span class="tw:grid tw:text-muted">
            <Icon of={MessageCircle} alone />
          </span>
          <span class="tw:flex-1 tw:min-w-0 tw:truncate">{chat.title}</span>
          <span class="tw:flex-none tw:text-muted tw:text-[.8rem]">
            {chat.kbName} · {chat.questions} {chat.questions === 1 ? "question" : "questions"} · {changedAgo(chat.at)}
          </span>
          <span class="tw:grid tw:text-muted">
            <Icon of={ChevronRight} alone size={14} />
          </span>
        </button>
      ))}
    </section>
  );
}

export function Start({
  choices,
  kb,
  heading: Heading,
  earlier,
  composer,
  notes,
  onAsk,
  onOpen,
}: {
  choices: ChatChoices | null;
  kb: KbChoice | undefined;
  /** "h2" on a page that has a title of its own. */
  heading: "h1" | "h2";
  earlier: KeptChat[];
  composer: ComponentChildren;
  /** What went wrong, if anything, under the box. */
  notes: ComponentChildren;
  onAsk: (question: string) => void;
  onOpen: (chat: KeptChat) => void;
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
      <div class="tw:flex tw:justify-center">
        <Scene service="bedrock_chat" />
      </div>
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
      <Earlier chats={earlier} onOpen={onOpen} />
    </section>
  );
}

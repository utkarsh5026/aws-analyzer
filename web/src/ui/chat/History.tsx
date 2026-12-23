/**
 * The Chat page's history, behind one button: this chat's questions, each a click away in the page, the whole of it to
 * keep, copied or downloaded as Markdown or JSON (lib/chatExport.ts), and the earlier chats to go back to. What's
 * still being answered isn't in it.
 */

import { Check, Copy, Download, History as HistoryIcon, TextSearch } from "lucide-preact";
import type { ChatTurn } from "../../api/chat";
import { useCopied } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import { CHAT_HOURS, type KeptChat, turnFacts } from "../../lib/chat";
import { type ChatFormat, chatFileName, chatJson, chatMarkdown } from "../../lib/chatExport";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { saveTextFile } from "../saveFile";
import { Popup } from "./Popup";

const BUTTON = `${GHOST} tw:inline-flex tw:items-center tw:whitespace-nowrap`;
export const TOP_BUTTON = `${BUTTON} tw:h-8 tw:disabled:opacity-50`;
const BOX = [
  "aa-chat-history tw:top-[calc(100%_+_8px)] tw:right-0 tw:w-[380px] tw:max-h-[min(560px,70vh)] tw:p-1.5",
  "tw:overflow-y-auto tw:[overscroll-behavior:contain]",
].join(" ");
const TITLE = [
  "tw:flex tw:items-baseline tw:gap-2 tw:m-0 tw:pt-2 tw:pb-1 tw:px-2.5 tw:text-[.8rem] tw:font-semibold",
  "tw:[&_span]:font-normal tw:[&_span]:text-muted tw:[&_span]:text-[.76rem]",
].join(" ");
const LINE = [
  "tw:flex tw:items-baseline tw:gap-2.5 tw:w-full tw:py-2 tw:px-2.5 tw:border-0 tw:rounded-[9px] tw:[background:none]",
  "tw:font-sans tw:text-left tw:text-ink tw:cursor-pointer tw:[&:hover:not(:disabled)]:bg-paper-2",
  "tw:disabled:cursor-default tw:disabled:opacity-55",
].join(" ");
const NUMBER = "tw:flex-none tw:font-mono tw:text-[.74rem] tw:font-medium tw:text-accent-deep";
const QUESTION = [
  "tw:text-[.88rem] tw:leading-[1.45] tw:[overflow-wrap:anywhere] tw:[display:-webkit-box]",
  "tw:[-webkit-box-orient:vertical] tw:[-webkit-line-clamp:2] tw:overflow-hidden",
].join(" ");
const UNDER = "tw:block tw:mt-0.5 tw:text-muted tw:text-[.76rem]";

const TYPES: Record<ChatFormat, string> = { markdown: "text/markdown", json: "application/json" };

/** A turn's place on the page, which its line here scrolls to. */
export function turnId(index: number): string {
  return `aa-chat-turn-${index + 1}`;
}

function goToTurn(index: number) {
  document.getElementById(turnId(index))?.scrollIntoView({ block: "start" });
}

function download(turns: ChatTurn[], format: ChatFormat) {
  const now = new Date();
  const text = format === "markdown" ? chatMarkdown(turns, now) : chatJson(turns, now);
  saveTextFile(chatFileName(turns, format, now), text, TYPES[format]);
}

function Keep({ turns }: { turns: ChatTurn[] }) {
  const [copied, copy] = useCopied();
  return (
    <div class="aa-chat-keep tw:flex tw:flex-wrap tw:gap-2 tw:pt-1.5 tw:pb-3 tw:px-2.5">
      <button
        type="button"
        class={BUTTON}
        title="To read or share: each question, its answer and its sources"
        onClick={() => download(turns, "markdown")}
      >
        <Icon of={Download} size={14} />
        Markdown
      </button>
      <button
        type="button"
        class={BUTTON}
        title="For code: the same, with each passage's text and the settings"
        onClick={() => download(turns, "json")}
      >
        <Icon of={Download} size={14} />
        JSON
      </button>
      <button type="button" class={BUTTON} onClick={() => copy(chatMarkdown(turns, new Date()))}>
        <Icon of={copied ? Check : Copy} size={14} />
        {copied ? "Copied" : "Copy all"}
      </button>
    </div>
  );
}

function ThisChat({ turns, onDone }: { turns: ChatTurn[]; onDone: () => void }) {
  return (
    <section aria-label="This chat">
      <h2 class={TITLE}>This chat</h2>
      {turns.map((turn, index) => (
        <button
          key={index}
          type="button"
          class={`aa-chat-outline ${LINE}`}
          title="Go to this question"
          onClick={() => {
            onDone();
            goToTurn(index);
          }}
        >
          <span class={NUMBER}>{index + 1}</span>
          <span class="tw:flex-1 tw:min-w-0">
            <span class={QUESTION}>{turn.question}</span>
            <span class={UNDER}>{turnFacts(turn).slice(0, 2).join(" · ")}</span>
          </span>
          {turn.retrieve_only ? (
            <span class="tw:self-center tw:grid tw:text-muted">
              <Icon of={TextSearch} alone size={14} />
            </span>
          ) : null}
        </button>
      ))}
      <Keep turns={turns} />
    </section>
  );
}

interface HistoryProps {
  turns: ChatTurn[];
  /** The earlier chats, without the one on the page. */
  earlier: KeptChat[];
  /** Whether a question is being answered: another chat isn't opened over it. */
  busy: boolean;
  onOpen: (chat: KeptChat) => void;
}

function Earlier({ chats, busy, onOpen }: { chats: KeptChat[]; busy: boolean; onOpen: (chat: KeptChat) => void }) {
  if (!chats.length) return null;
  return (
    <section aria-label="Earlier chats" class="tw:[&:not(:first-child)]:border-t tw:border-line">
      <h2 class={TITLE}>
        Earlier chats <span>kept for {CHAT_HOURS} hours, while the server runs</span>
      </h2>
      {chats.map((chat) => (
        <button
          key={chat.id}
          type="button"
          class={`aa-chat-earlier ${LINE}`}
          disabled={busy}
          onClick={() => onOpen(chat)}
        >
          <span class="tw:flex-1 tw:min-w-0">
            <span class={QUESTION}>{chat.title}</span>
            <span class={UNDER}>
              {chat.kbName} · {chat.questions} {chat.questions === 1 ? "question" : "questions"} · {changedAgo(chat.at)}
            </span>
          </span>
        </button>
      ))}
    </section>
  );
}

/** The History button and what it opens; nothing before there's a chat to show. */
export function History({ turns, earlier, busy, onOpen }: HistoryProps) {
  if (!turns.length && !earlier.length) return null;
  return (
    <Popup
      hint="This chat's questions, to jump to or download, and your earlier chats"
      title="History"
      buttonClass={TOP_BUTTON}
      boxClass={BOX}
      face={
        <>
          <Icon of={HistoryIcon} size={14} />
          History
        </>
      }
    >
      {(close) => (
        <>
          {turns.length ? <ThisChat turns={turns} onDone={close} /> : null}
          <Earlier
            chats={earlier}
            busy={busy}
            onOpen={(chat) => {
              close();
              onOpen(chat);
            }}
          />
        </>
      )}
    </Popup>
  );
}

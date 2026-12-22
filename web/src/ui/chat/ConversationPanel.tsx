/**
 * The conversation so far, beside the chat: every question in order, each a click away in the page, and the whole of
 * it to keep, copied or downloaded as Markdown or JSON (lib/chatExport.ts). What's still being answered isn't in it.
 */

import { Check, Copy, Download, TextSearch } from "lucide-preact";
import type { ChatTurn } from "../../api/chat";
import { useCopied } from "../../blocks/actions";
import { turnFacts } from "../../lib/chat";
import { type ChatFormat, chatFileName, chatJson, chatMarkdown, questionCount } from "../../lib/chatExport";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { saveTextFile } from "../saveFile";
import { SidePanel } from "./SidePanel";

const BUTTON = `${GHOST} tw:inline-flex tw:items-center tw:whitespace-nowrap`;
const KEEP = "aa-chat-keep tw:py-3.5 tw:px-4 tw:border-b tw:border-line";
const LINE = [
  "aa-chat-outline tw:flex tw:items-baseline tw:gap-2.5 tw:w-full tw:py-2.5 tw:px-4 tw:border-0 tw:[background:none]",
  "tw:font-sans tw:text-left tw:text-ink tw:cursor-pointer tw:hover:bg-paper-2/60",
].join(" ");
const NUMBER = "tw:flex-none tw:font-mono tw:text-[.74rem] tw:font-medium tw:text-accent-deep";
const QUESTION = [
  "tw:text-[.88rem] tw:leading-[1.45] tw:[overflow-wrap:anywhere] tw:[display:-webkit-box]",
  "tw:[-webkit-box-orient:vertical] tw:[-webkit-line-clamp:2] tw:overflow-hidden",
].join(" ");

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
    <div class={KEEP}>
      <div class="tw:flex tw:flex-wrap tw:gap-2">
        <button type="button" class={BUTTON} onClick={() => download(turns, "markdown")}>
          <Icon of={Download} size={14} />
          Markdown
        </button>
        <button type="button" class={BUTTON} onClick={() => download(turns, "json")}>
          <Icon of={Download} size={14} />
          JSON
        </button>
        <button type="button" class={BUTTON} onClick={() => copy(chatMarkdown(turns, new Date()))}>
          <Icon of={copied ? Check : Copy} size={14} />
          {copied ? "Copied" : "Copy all"}
        </button>
      </div>
      <p class="tw:mt-2.5 tw:mb-0 tw:text-muted tw:text-[.8rem] tw:leading-[1.5]">
        {questionCount(turns)}, with answers and sources. Markdown is for reading; JSON also has each passage's text and
        the settings.
      </p>
    </div>
  );
}

export function ConversationPanel({ turns, onClose }: { turns: ChatTurn[]; onClose: () => void }) {
  return (
    <SidePanel title="Conversation" onClose={onClose}>
      <Keep turns={turns} />
      <nav aria-label="Questions" class="tw:py-1.5">
        {turns.map((turn, index) => (
          <button key={index} type="button" class={LINE} title="Go to this question" onClick={() => goToTurn(index)}>
            <span class={NUMBER}>{index + 1}</span>
            <span class="tw:flex-1 tw:min-w-0">
              <span class={QUESTION}>{turn.question}</span>
              <span class="tw:block tw:mt-0.5 tw:text-muted tw:text-[.76rem]">
                {turnFacts(turn).slice(0, 2).join(" · ")}
              </span>
            </span>
            {turn.retrieve_only ? (
              <span class="tw:self-center tw:grid tw:text-muted">
                <Icon of={TextSearch} alone size={14} />
              </span>
            ) : null}
          </button>
        ))}
      </nav>
    </SidePanel>
  );
}

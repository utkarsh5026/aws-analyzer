/**
 * What the editor's chat has at its top wherever it is: where to put it (beside the code, a tab, in the code), how big
 * its text is, a new session and closing it. Moving it keeps the conversation and the question shown.
 */

import type { LucideIcon } from "lucide-preact";
import { ALargeSmall, AppWindow, Columns2, Maximize2, PanelRight, Plus, TextSelect, X } from "lucide-preact";
import { CHAT_PLACES, type ChatPlace, nextSize, textPx } from "../../../lib/codeChat";
import { codeChat, setCodeChat } from "../../../state";
import { Icon } from "../../Icon";
import { ICON_BUTTON } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const PLACES = [
  "aa-ask-places tw:inline-flex tw:flex-none tw:p-px tw:mr-1 tw:border tw:border-line tw:rounded-lg tw:bg-surface",
].join(" ");
const PLACE = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:h-6 tw:px-[7px] tw:border-0 tw:rounded-md tw:[background:none]",
  "tw:text-muted tw:[font:500_.75rem_var(--sans)] tw:cursor-pointer tw:hover:text-ink tw:whitespace-nowrap",
  "tw:aria-pressed:bg-accent-soft tw:aria-pressed:text-ink",
].join(" ");
const DRAWING: Record<ChatPlace, LucideIcon> = { side: PanelRight, tab: AppWindow, code: TextSelect };

/** The chat's text size as a style, for its parts to size their words by (--aa-chat-px). */
export function chatStyle(): Record<string, string> {
  return { "--aa-chat-px": `${textPx(codeChat.value)}px` };
}

function PlacePicker({ ask }: { ask: CodeAsk }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <fieldset> would draw a box of its own
    <span class={PLACES} role="group" aria-label="Where the chat is">
      {CHAT_PLACES.map(({ place, label }) => {
        const isHere = ask.place === place;
        return (
          <button
            key={place}
            type="button"
            class={PLACE}
            aria-label={label}
            aria-pressed={isHere}
            title={isHere ? `The chat is here: ${label.toLowerCase()}` : `Move the chat: ${label.toLowerCase()}`}
            onClick={() => ask.moveTo(place)}
          >
            <Icon of={DRAWING[place]} alone size={15} />
            {isHere ? <span>{label}</span> : null}
          </button>
        );
      })}
    </span>
  );
}

export function ChatTools({ ask }: { ask: CodeAsk }) {
  const { size, isWhole, place } = codeChat.value;
  const wholeWords = isWhole ? "Put it beside the code" : "Give it the whole editor";
  return (
    <span class="aa-ask-tools tw:ml-auto tw:flex tw:flex-none tw:items-center tw:gap-px">
      <PlacePicker ask={ask} />
      <button
        type="button"
        class={ICON_BUTTON}
        aria-label={`Text size: ${size}`}
        title={`Text size: ${size}. Click for ${nextSize(size)}`}
        onClick={() => setCodeChat({ size: nextSize(size) })}
      >
        <Icon of={ALargeSmall} alone size={17} />
      </button>
      {place === "tab" ? (
        <button
          type="button"
          class={ICON_BUTTON}
          aria-label={wholeWords}
          title={wholeWords}
          onClick={() => setCodeChat({ isWhole: !isWhole })}
        >
          <Icon of={isWhole ? Columns2 : Maximize2} alone size={15} />
        </button>
      ) : null}
      <button
        type="button"
        class={ICON_BUTTON}
        aria-label="New session"
        title="New session"
        disabled={!ask.session}
        onClick={ask.startAgain}
      >
        <Icon of={Plus} alone size={16} />
      </button>
      <button type="button" class={ICON_BUTTON} aria-label="Close the chat" title="Close (Esc)" onClick={ask.close}>
        <Icon of={X} alone size={16} />
      </button>
    </span>
  );
}

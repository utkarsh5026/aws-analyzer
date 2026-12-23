/**
 * Where a question is typed on the Chat page: a box that grows with it, what it's asked with along its foot (the
 * knowledge base, the model, what comes back and the settings, `children`), and a round button that sends, or stops
 * the answer being written. Enter sends, Shift+Enter starts a new line, and ↑ in
 * the empty box brings back the last question to change. The next question can be typed while one is answered.
 */

import { ArrowUp, Square } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isSendKey } from "../../lib/chat";

const BOX = [
  "aa-chat-composer tw:relative tw:flex tw:flex-col tw:gap-1 tw:w-full tw:pt-3 tw:pr-2.5 tw:pb-2.5 tw:pl-4.5 tw:border",
  "tw:border-line-2 tw:rounded-2xl tw:bg-surface tw:cursor-text",
  "tw:[box-shadow:0_12px_32px_-20px_rgba(43,38,34,.35)]",
  "tw:[transition:border-color_.15s_ease,box-shadow_.2s_ease] tw:motion-reduce:[transition:none]",
  "tw:focus-within:border-accent",
  "tw:focus-within:[box-shadow:0_0_0_3px_color-mix(in_srgb,var(--accent)_12%,transparent)]",
].join(" ");
const AREA = [
  "aa-chat-input tw:w-full tw:resize-none tw:border-0 tw:[background:none] tw:p-0 tw:pr-2 tw:max-h-[36vh]",
  "tw:font-sans tw:text-[1rem] tw:leading-[1.55] tw:text-ink tw:placeholder:text-muted",
  "tw:placeholder:opacity-80 tw:[&:is(html_*):focus-visible]:[outline:none]",
  "tw:[.aa-large_&]:min-h-13",
].join(" ");
const SEND = [
  "aa-chat-send tw:grid tw:place-items-center tw:flex-none tw:ml-auto tw:w-9 tw:h-9 tw:border-0 tw:rounded-full",
  "tw:bg-accent tw:text-surface tw:cursor-pointer tw:hover:bg-accent-deep tw:active:scale-95",
  "tw:[transition:scale_.12s_ease,background-color_.12s_ease,opacity_.12s] tw:motion-reduce:[transition:none]",
  "tw:disabled:opacity-35 tw:disabled:cursor-default tw:disabled:active:scale-100",
].join(" ");
const LINE_ROOM = 2;

interface ComposerProps {
  /** Whether a question is being answered: the button then stops it. */
  busy: boolean;
  /** Whether there's nothing to ask (no knowledge base). */
  disabled: boolean;
  placeholder: string;
  /** The question asked last, for ↑ ('' for none). */
  last: string;
  /** What the box starts with ('' for nothing). */
  draft?: string;
  /** Larger, for the start of a conversation. */
  large?: boolean;
  /** Whether it only searches, which the send button says. */
  retrieveOnly: boolean;
  onSend: (question: string) => void;
  onStop: () => void;
  /** What the question is asked with, along the box's foot. */
  children: ComponentChildren;
}

export function Composer({
  busy,
  disabled,
  placeholder,
  last,
  draft = "",
  large = false,
  retrieveOnly,
  onSend,
  onStop,
  children,
}: ComposerProps) {
  const [text, setText] = useState(draft);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + LINE_ROOM}px`;
  }, [text]);
  useEffect(() => {
    if (!disabled) area.current?.focus({ preventScroll: true });
  }, [disabled]);

  const send = () => {
    if (busy || disabled || !text.trim()) return;
    onSend(text.trim());
    setText("");
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" && !text && last) {
      event.preventDefault();
      setText(last);
      return;
    }
    if (!isSendKey(event)) return;
    event.preventDefault();
    send();
  };

  return (
    <form
      class={`${BOX}${large ? " aa-large" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        ref={area}
        class={AREA}
        aria-label="Your question"
        placeholder={placeholder}
        rows={1}
        value={text}
        disabled={disabled}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={keyed}
      />
      <div class="tw:flex tw:items-center tw:gap-1 tw:mt-1.5 tw:-ml-2">
        {children}
        {busy ? (
          <button key="stop" class={SEND} type="button" aria-label="Stop" title="Stop" onClick={onStop}>
            <Square size={13} fill="currentColor" strokeWidth={0} aria-hidden="true" />
          </button>
        ) : (
          <button
            key="send"
            class={SEND}
            type="submit"
            aria-label={retrieveOnly ? "Search" : "Ask"}
            title={retrieveOnly ? "Search (Enter)" : "Ask (Enter)"}
            disabled={disabled || !text.trim()}
          >
            <ArrowUp size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
}

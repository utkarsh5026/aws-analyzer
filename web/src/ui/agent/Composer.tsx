/**
 * Where a question is typed: a box that grows with what's typed, Enter sends (Shift+Enter starts a new line), and a
 * round button that sends, or stops the agent while it works. `large` is the hero's, front and centre on an empty
 * conversation; the other sits under the conversation.
 */

import { ArrowUp, Square } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isSendKey } from "../../lib/chat";

const BOX = [
  "aa-ag-composer tw:relative tw:flex tw:items-end tw:gap-2.5 tw:w-full tw:border tw:border-line-2 tw:bg-surface",
  "tw:[transition:border-color_.15s_ease,box-shadow_.2s_ease] tw:motion-reduce:[transition:none]",
  "tw:focus-within:border-accent",
  "tw:focus-within:[box-shadow:0_0_0_4px_color-mix(in_srgb,var(--accent)_12%,transparent),0_10px_30px_-12px_rgba(43,38,34,.25)]",
  "tw:[&.aa-large]:rounded-[20px] tw:[&.aa-large]:p-3 tw:[&.aa-large]:pl-5",
  "tw:[&.aa-large]:[box-shadow:0_14px_40px_-18px_rgba(43,38,34,.3)]",
  "tw:[&:not(.aa-large)]:rounded-2xl tw:[&:not(.aa-large)]:py-2 tw:[&:not(.aa-large)]:pr-2 tw:[&:not(.aa-large)]:pl-4",
  "tw:[&:not(.aa-large)]:[box-shadow:0_8px_28px_-16px_rgba(43,38,34,.35)]",
].join(" ");
const AREA = [
  "aa-ag-input tw:flex-1 tw:min-w-0 tw:resize-none tw:border-0 tw:[background:none] tw:py-1.5 tw:px-0",
  "tw:[&:is(html_*)]:text-ink tw:[&:is(html_*)]:leading-[1.5] tw:[&:is(html_*):focus-visible]:[outline:none]",
  "tw:[&:is(html_*)]:[font-family:var(--sans)] tw:[&:is(html_*)]:text-[.98rem]",
  "tw:[.aa-large_&]:text-[1.12rem] tw:[.aa-large_&]:min-h-14 tw:max-h-[40vh]",
  "tw:placeholder:text-muted tw:placeholder:opacity-80",
].join(" ");
const SEND = [
  "aa-ag-send tw:grid tw:place-items-center tw:flex-none tw:rounded-full tw:border-0 tw:cursor-pointer",
  "tw:bg-accent tw:text-surface tw:[transition:transform_.12s_ease,background-color_.12s_ease,opacity_.12s]",
  "tw:hover:bg-accent-deep tw:active:scale-95 tw:disabled:opacity-35 tw:disabled:cursor-default",
  "tw:disabled:active:scale-100 tw:[.aa-large_&]:w-11 tw:[.aa-large_&]:h-11 tw:w-9 tw:h-9",
  "tw:[&.aa-stop]:bg-ink tw:motion-reduce:[transition:none]",
].join(" ");
const LINE_HEIGHT_ROOM = 2;

export function Composer({
  busy,
  disabled = false,
  large = false,
  placeholder,
  onSend,
  onStop,
  seed,
}: {
  busy: boolean;
  disabled?: boolean;
  large?: boolean;
  placeholder: string;
  onSend: (question: string) => void;
  onStop: () => void;
  /** Words to put in the box (a suggestion clicked), with a counter so the same words twice still land. */
  seed?: { text: string; times: number } | undefined;
}) {
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);

  const fit = () => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + LINE_HEIGHT_ROOM}px`;
  };

  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    area.current?.focus();
  }, [seed?.times]);
  useEffect(fit, [text]);
  useEffect(() => {
    if (large) area.current?.focus();
  }, [large]);

  const send = () => {
    const question = text.trim();
    if (busy || disabled || !question) return;
    onSend(question);
    setText("");
  };

  return (
    <form
      class={`${BOX}${large ? " aa-large" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) onStop();
        else send();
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
        onKeyDown={(event) => {
          if (!isSendKey(event)) return;
          event.preventDefault();
          send();
        }}
      />
      {busy ? (
        <button class={`${SEND} aa-stop`} type="submit" aria-label="Stop: answer with what it read so far">
          <Square size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" />
        </button>
      ) : (
        <button class={SEND} type="submit" aria-label="Ask" disabled={disabled || !text.trim()}>
          <ArrowUp size={large ? 20 : 17} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </form>
  );
}

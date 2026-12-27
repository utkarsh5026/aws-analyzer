/** The box under an artifact that asks for a change to it, or to the part picked: a few ideas to click, or typed. */

import { ArrowUp, X } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { CHANGE_IDEAS } from "../../lib/artifacts";
import { Icon } from "../Icon";
import { CHIP, GHOST, RUN } from "../look";
import { useEscape } from "../useEscape";

const BOX = [
  "aa-artifact-change tw:flex-none tw:flex tw:flex-col tw:gap-2.5 tw:m-0 tw:py-3.5 tw:px-4 tw:border-t tw:border-line",
  "tw:bg-page",
].join(" ");
const IDEA = `${CHIP} tw:text-ink tw:[font-family:inherit]`;
const WORDS = [
  "tw:flex-1 tw:min-w-0 tw:h-10 tw:px-3.5 tw:rounded-lg tw:border tw:border-line tw:bg-surface tw:text-ink",
  "tw:[&:is(html_*)]:[font:inherit]",
].join(" ");

export function ChangeBox({
  placeholder,
  onSend,
  onClose,
}: {
  placeholder: string;
  onSend: (words: string) => void;
  onClose: () => void;
}) {
  const [words, setWords] = useState("");
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  useEscape(onClose);
  const send = (event: Event) => {
    event.preventDefault();
    if (words.trim()) onSend(words.trim());
  };
  return (
    <form class={BOX} onSubmit={send}>
      <div class="tw:flex tw:items-center tw:gap-2">
        <input
          ref={box}
          class={WORDS}
          value={words}
          placeholder={placeholder}
          aria-label={placeholder}
          onInput={(event) => setWords(event.currentTarget.value)}
        />
        <button type="submit" class={RUN} disabled={!words.trim()} aria-label="Make the change">
          <Icon of={ArrowUp} alone />
        </button>
        <button type="button" class={GHOST} onClick={onClose} aria-label="Leave it as it is">
          <Icon of={X} alone />
        </button>
      </div>
      <div class="tw:flex tw:flex-wrap tw:gap-1.5">
        {CHANGE_IDEAS.map((idea) => (
          <button key={idea} type="button" class={IDEA} onClick={() => onSend(idea)}>
            {idea}
          </button>
        ))}
      </div>
    </form>
  );
}

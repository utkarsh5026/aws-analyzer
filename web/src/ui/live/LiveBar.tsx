/**
 * The bar a live view keeps in sight: whether it follows or is held still, a search of what came, the button that
 * holds the list or goes on, and the way out.
 */

import { Search, Square } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const BAR = [
  "aa-lv-bar tw:sticky tw:top-[var(--bar)] tw:z-5 tw:flex tw:items-center tw:gap-2.5 tw:py-2.5 tw:bg-page",
  "tw:[&_.aa-ghost]:inline-flex tw:[&_.aa-ghost]:items-center tw:[&_.aa-ghost]:gap-1.5 tw:[&_.aa-ghost]:h-9",
  "tw:[&_.aa-ghost]:px-3 tw:[&_.aa-ghost]:whitespace-nowrap",
].join(" ");
const FIND = [
  "aa-lv-find tw:flex tw:items-center tw:gap-2 tw:flex-1 tw:min-w-0 tw:h-9 tw:px-3 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-surface tw:text-muted tw:focus-within:border-accent tw:[&_input]:flex-1 tw:[&_input]:min-w-0",
  "tw:[&_input]:border-0 tw:[&_input]:outline-none tw:[&_input]:[background:none] tw:[&_input]:text-ink",
  "tw:[&_input]:[font:inherit] tw:[&_input]:text-[.88rem] tw:[&_small]:whitespace-nowrap tw:[&_small]:text-[.78rem]",
].join(" ");
const DOT = [
  "aa-live-dot tw:inline-block tw:flex-none tw:w-2 tw:h-2 tw:rounded-full tw:bg-line-2 tw:[&.aa-on]:bg-ok",
  "tw:[&.aa-held]:bg-warn tw:motion-safe:[&.aa-on]:[animation:aa-pulse_2s_ease-in-out_infinite]",
].join(" ");

interface LiveStateProps {
  isPaused: boolean;
  /** Why it stopped by itself, '' while it follows. */
  ended: string;
  /** How long it has run: '3 min', '' to leave it out. */
  ran: string;
}

/** 'Live · 3 min', 'Held still · 3 min', or 'Live stopped', with its dot. */
export function LiveState({ isPaused, ended, ran }: LiveStateProps) {
  const dot = ended ? "" : isPaused ? " aa-held" : " aa-on";
  const words = ended ? "Live stopped" : isPaused ? "Held still" : "Live";
  return (
    <span
      class="aa-lv-state tw:inline-flex tw:items-center tw:gap-2 tw:text-muted tw:text-[.84rem] tw:whitespace-nowrap"
      title={ended}
    >
      <span class={`${DOT}${dot}`} aria-hidden="true" />
      {ran && !ended ? `${words} · ${ran}` : words}
    </span>
  );
}

interface LiveSearchProps {
  words: string;
  /** 'Search the live lines: words, -word to leave out' */
  hint: string;
  /** '51 of 1,409 lines' */
  found: string;
  onWords: (words: string) => void;
}

export function LiveSearch({ words, hint, found, onWords }: LiveSearchProps) {
  return (
    <label class={FIND}>
      <Icon of={Search} />
      <input
        type="search"
        value={words}
        placeholder={hint}
        aria-label={hint}
        onInput={(event) => onWords(event.currentTarget.value)}
      />
      <small>{found}</small>
    </label>
  );
}

export function LiveBar({ onStop, children }: { onStop?: () => void; children: ComponentChildren }) {
  return (
    <div class={BAR}>
      {children}
      {onStop ? (
        <button type="button" class={`${GHOST} aa-lv-stop`} onClick={onStop}>
          <Icon of={Square} />
          Stop live
        </button>
      ) : null}
    </div>
  );
}

/**
 * The filter box over a list run on opening: what's typed narrows the report's tables in the page, as you type, and
 * the line beside it says how many rows are left of how many. `/` puts the cursor in it.
 */

import { Search } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { RowCount } from "../lib/rowFilter";
import { Icon } from "./Icon";
import { SR } from "./look";

const BAR = "aa-list-filter tw:flex tw:items-center tw:gap-3 tw:max-w-[72rem] tw:mt-3.5 tw:mb-3";
const BOX = [
  "aa-list-filter-box tw:flex tw:items-center tw:gap-2 tw:[flex:1_1_320px] tw:min-w-0 tw:max-w-[40rem] tw:px-3",
  "tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-muted",
  "tw:focus-within:[outline:2px_solid_var(--accent-soft)] tw:focus-within:border-accent",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-2 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&:is(html_*)_input]:[outline:none] tw:[&_:focus-visible]:[outline:none]",
  "tw:[&_input]:text-ink tw:[&_input]:font-sans tw:[&_input]:text-[.9rem]",
  "tw:[&_input::-webkit-search-cancel-button]:[filter:grayscale(1)]",
  "tw:[&_input::-webkit-search-cancel-button]:opacity-50",
].join(" ");
const COUNT =
  "aa-list-filter-count tw:text-muted tw:text-[.84rem] tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]";
const SLASH = "aa-list-filter-key tw:text-[.72rem]";

const FOCUS_KEY = "/";

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** Puts the cursor in `box` when / is pressed anywhere but in a box being typed in. */
function useSlashToFocus(box: { current: HTMLInputElement | null }) {
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== FOCUS_KEY || isTyping(event.target) || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      box.current?.focus();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, []);
}

function countText(count: RowCount, filtering: boolean): string {
  const total = count.total.toLocaleString();
  if (!filtering) return `${total} ${count.total === 1 ? "row" : "rows"}`;
  return `${count.shown.toLocaleString()} of ${total}`;
}

interface ListFilterProps {
  /** What the list is of, for the box's words ('Inference profiles'). */
  what: string;
  text: string;
  count: RowCount;
  onText: (text: string) => void;
}

export function ListFilter({ what, text, count, onText }: ListFilterProps) {
  const box = useRef<HTMLInputElement>(null);
  useSlashToFocus(box);
  return (
    <search class={BAR}>
      <label class={BOX}>
        <Icon of={Search} />
        <span class={SR}>{`Filter ${what}`}</span>
        <input
          ref={box}
          type="search"
          placeholder={`Filter ${what.toLowerCase()}…`}
          value={text}
          autocomplete="off"
          spellcheck={false}
          onInput={(event) => onText(event.currentTarget.value)}
        />
        {text ? null : <kbd class={SLASH}>{FOCUS_KEY}</kbd>}
      </label>
      <span class={COUNT} role="status">
        {countText(count, text.trim() !== "")}
      </span>
    </search>
  );
}

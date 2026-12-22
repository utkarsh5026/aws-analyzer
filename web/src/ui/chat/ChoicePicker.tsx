/**
 * A picker for the Chat page's knowledge base and model: a small field naming the one picked (its ID is its tooltip) that
 * opens a short list under it, searched by name or ID as you type. ↑ ↓ move, Enter picks, Esc or a click outside closes. While
 * the choices are read, when they couldn't be, when there are none and when nothing matches, it says so.
 */

import { Check, ChevronDown } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Choice, rankChoices, stepTo } from "../../lib/choices";
import { Icon } from "../Icon";

const PICK_LINE = [
  "aa-pick-line tw:flex tw:items-start tw:gap-2 tw:py-[7px] tw:px-2 tw:rounded-[7px] tw:cursor-pointer",
  "tw:[&.aa-marked]:bg-paper-2",
].join(" ");
const PICK_TEXT = "aa-pick-text tw:flex tw:flex-col tw:gap-[1px] tw:min-w-0 tw:flex-1";
const PICK_NAME = [
  "aa-pick-name tw:flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:text-[.9rem] tw:font-medium",
  "tw:overflow-hidden tw:whitespace-nowrap tw:text-ellipsis",
  "tw:[.aa-pick-line.aa-picked_&]:text-accent-deep tw:[.aa-pick-line.aa-picked_&]:font-semibold",
].join(" ");
const PICK_NOTE = [
  "aa-pick-note tw:flex-none tw:py-0 tw:px-1.5 tw:rounded-[9px] tw:bg-bad-soft tw:text-bad",
  "tw:text-[.7rem] tw:font-medium",
].join(" ");
const PICK_ID = [
  "aa-pick-id tw:overflow-hidden tw:whitespace-nowrap tw:text-ellipsis tw:block tw:text-muted",
  "tw:text-[.76rem] tw:[&:is(html_*)_code]:font-mono tw:[&:is(html_*)_code]:text-[.74rem]",
].join(" ");
const PICK_EMPTY = "aa-pick-empty tw:flex-1 tw:text-muted tw:text-[.88rem]";
const PICK_FIELD = [
  "aa-pick-field tw:flex tw:items-center tw:gap-1.5 tw:max-w-[300px] tw:h-8.5 tw:py-0 tw:px-2.5 tw:border",
  "tw:border-transparent tw:rounded-lg tw:[background:none] tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:[transition:background-color_.12s_ease] tw:motion-reduce:[transition:none]",
  "tw:[&:hover:not(:disabled)]:bg-paper-2 tw:[.aa-pick.aa-open_&]:bg-paper-2",
  "tw:disabled:cursor-default tw:disabled:opacity-75",
].join(" ");
const PICK_CARET = [
  "aa-pick-caret tw:flex-none tw:grid tw:text-muted tw:[transition:transform_.12s]",
  "tw:motion-reduce:[transition:none] tw:[.aa-pick.aa-open_&]:[transform:rotate(180deg)]",
].join(" ");
const PICK_POP = [
  "aa-pick-pop tw:absolute tw:top-[100%] tw:left-0 tw:z-30 tw:flex tw:flex-col tw:w-[380px]",
  "tw:max-w-[calc(100vw_-_32px)] tw:mt-1.5 tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-surface",
  "tw:[box-shadow:0_10px_28px_rgba(20,16,12,.16)] tw:overflow-hidden",
].join(" ");
const PICK_SEARCH = [
  "aa-pick-search tw:m-2 tw:py-[7px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-paper",
  "tw:text-ink tw:text-[.88rem] tw:[.aa-chat_&:focus-visible]:[outline:none]",
  "tw:[.aa-chat_&:focus-visible]:border-accent",
].join(" ");
const PICK_LIST = [
  "aa-pick-list tw:max-h-[288px] tw:m-0 tw:pt-0 tw:px-1.5 tw:pb-1.5 tw:overflow-y-auto",
  "tw:[overscroll-behavior:contain] tw:list-none tw:[scrollbar-width:thin]",
  "tw:[scrollbar-color:var(--line-2)_transparent]",
].join(" ");
const PICK_COUNT = [
  "aa-pick-count tw:m-0 tw:pt-1.5 tw:px-3.5 tw:pb-2 tw:border-t tw:border-t-line tw:text-muted",
  "tw:text-[.76rem]",
].join(" ");

const DOWN = "ArrowDown";
const UP = "ArrowUp";
const ENTER = "Enter";
const ESCAPE = "Escape";

/** What the picker is for, in the words it uses: its label, what it calls one, and what it says when there's none. */
export interface PickerWords {
  label: string;
  /** What one is called, for 'Search knowledge bases' and 'No knowledge base matches'. */
  one: string;
  many: string;
  /** What the closed field says when there's nothing to pick. */
  none: string;
}

interface PickerProps {
  words: PickerWords;
  /** The lines to pick from; null while they're read. */
  choices: Choice[] | null;
  /** Why they couldn't be read ('' when they were). */
  problem: string;
  value: string;
  disabled: boolean;
  onPick: (id: string) => void;
}

/** Everything a line says, for its tooltip: its name, ID, what it is and its description. */
function fullText(choice: Choice | undefined): string {
  if (!choice) return "";
  const idLine = [choice.id, choice.about, choice.note].filter(Boolean).join(" · ");
  return [choice.name, idLine, choice.description].filter(Boolean).join("\n");
}

function lineId(listId: string, index: number): string {
  return `${listId}-${index}`;
}

function ChoiceLine({
  id,
  choice,
  isMarked,
  isPicked,
  onPick,
  onPoint,
}: {
  id: string;
  choice: Choice;
  isMarked: boolean;
  isPicked: boolean;
  onPick: () => void;
  onPoint: () => void;
}) {
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isMarked) line.current?.scrollIntoView({ block: "nearest" });
  }, [isMarked]);
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    <li
      ref={line}
      id={id}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the picker's listbox
      role="option"
      aria-selected={isPicked}
      class={`${PICK_LINE}${isMarked ? " aa-marked" : ""}${isPicked ? " aa-picked" : ""}`}
      title={fullText(choice)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      <span
        class="aa-pick-tick tw:flex-none tw:w-[1em] tw:text-accent tw:text-[.85rem] tw:leading-[1.35]"
        aria-hidden="true"
      >
        {isPicked ? <Icon of={Check} alone size={14} /> : null}
      </span>
      <span class={PICK_TEXT}>
        <span class={PICK_NAME}>
          {choice.name}
          {choice.note ? <span class={PICK_NOTE}>{choice.note}</span> : null}
        </span>
        <span class={PICK_ID}>
          <code>{choice.id}</code>
          {choice.about ? <span> · {choice.about}</span> : null}
        </span>
      </span>
    </li>
  );
}

/** What the closed field says: the one picked, or why there's nothing to pick yet. */
function FaceText({
  words,
  choices,
  problem,
  picked,
}: {
  words: PickerWords;
  choices: Choice[] | null;
  problem: string;
  picked: Choice | undefined;
}) {
  if (problem) return <span class={PICK_EMPTY}>Couldn't read the {words.many}</span>;
  if (!choices) return <span class={PICK_EMPTY}>Reading the {words.many}…</span>;
  if (!choices.length) return <span class={PICK_EMPTY}>{words.none}</span>;
  if (!picked) return <span class={PICK_EMPTY}>Pick a {words.one}</span>;
  return (
    <span class={PICK_NAME}>
      <span class="tw:truncate">{picked.name}</span>
      {picked.note ? <span class={PICK_NOTE}>{picked.note}</span> : null}
    </span>
  );
}

/** Closes the list on a press anywhere outside `box` while it's open. */
function useOutsideClick(box: { current: HTMLElement | null }, isOpen: boolean, onOutside: () => void): void {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    if (!isOpen) return;
    const pressed = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("pointerdown", pressed);
    return () => document.removeEventListener("pointerdown", pressed);
  }, [isOpen, box]);
}

/** A field that picks one of `choices`, searched by name or ID. */
export function ChoicePicker({ words, choices, problem, value, disabled, onPick }: PickerProps) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [marked, setMarked] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = `aa-pick-${words.one.replace(/\W+/g, "-")}`;

  const all = choices ?? [];
  const shown = rankChoices(all, query);
  const picked = all.find((choice) => choice.id === value);
  const canOpen = !disabled && !problem && all.length > 0;

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) field.current?.focus();
  };
  const open = () => {
    if (!canOpen) return;
    setQuery("");
    setMarked(
      Math.max(
        0,
        all.findIndex((choice) => choice.id === value),
      ),
    );
    setOpen(true);
  };
  const pick = (choice: Choice | undefined) => {
    if (!choice) return;
    if (choice.id !== value) onPick(choice.id);
    close(true);
  };

  useOutsideClick(box, isOpen, () => close(false));
  useLayoutEffect(() => {
    if (isOpen) search.current?.focus();
  }, [isOpen]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const typed = (text: string) => {
    setQuery(text);
    setMarked(0);
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === DOWN || event.key === UP) {
      event.preventDefault();
      setMarked((now) => stepTo(now, event.key === DOWN ? 1 : -1, shown.length));
    } else if (event.key === ENTER) {
      event.preventDefault();
      pick(shown[marked]);
    } else if (event.key === ESCAPE) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  const fieldKeyed = (event: KeyboardEvent) => {
    if (event.key !== DOWN && event.key !== UP) return;
    event.preventDefault();
    open();
  };

  return (
    <div class={`aa-pick tw:relative tw:flex tw:items-center tw:min-w-0 ${isOpen ? " aa-open" : ""}`} ref={box}>
      <span class="aa-pick-label tw:flex-none tw:text-muted tw:text-[.8rem]" id={`${listId}-label`}>
        {words.label}
      </span>
      <button
        ref={field}
        class={PICK_FIELD}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={`${listId}-label`}
        aria-busy={!choices && !problem}
        title={problem || fullText(picked)}
        disabled={!canOpen}
        onClick={() => (isOpen ? close(false) : open())}
        onKeyDown={fieldKeyed}
      >
        <FaceText words={words} choices={choices} problem={problem} picked={picked} />
        <span class={PICK_CARET} aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>
      {isOpen ? (
        <div class={PICK_POP}>
          <input
            ref={search}
            class={PICK_SEARCH}
            type="text"
            aria-label={`Search ${words.many} by name or ID`}
            aria-controls={listId}
            aria-activedescendant={marked >= 0 && shown.length ? lineId(listId, marked) : undefined}
            placeholder={`Search ${words.many} by name or ID…`}
            value={query}
            onInput={(event) => typed(event.currentTarget.value)}
            onKeyDown={keyed}
          />
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the picker's list */}
          <ul class={PICK_LIST} id={listId} role="listbox" aria-label={words.label}>
            {shown.map((choice, index) => (
              <ChoiceLine
                key={choice.id}
                id={lineId(listId, index)}
                choice={choice}
                isMarked={index === marked}
                isPicked={choice.id === value}
                onPick={() => pick(choice)}
                onPoint={() => setMarked(index)}
              />
            ))}
          </ul>
          {shown.length ? (
            <p class={PICK_COUNT}>
              {query.trim() ? `${shown.length} of ${all.length}` : `${all.length}`}{" "}
              {all.length === 1 ? words.one : words.many}
            </p>
          ) : (
            <p class="aa-pick-nothing tw:m-0 tw:text-muted tw:p-3.5 tw:border-t-0 tw:text-[.85rem]">
              No {words.one} matches “{query.trim()}”. Try part of its name or its ID.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

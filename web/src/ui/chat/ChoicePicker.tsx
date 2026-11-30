/**
 * A picker for the Chat page's knowledge base and model: a field showing the one picked (its name and ID) that opens a
 * short list under it, searched by name or ID as you type. ↑ ↓ move, Enter picks, Esc or a click outside closes. While
 * the choices are read, when they couldn't be, when there are none and when nothing matches, it says so.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type Choice, rankChoices, stepTo } from "../../lib/choices";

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
      class={`aa-pick-line${isMarked ? " aa-marked" : ""}${isPicked ? " aa-picked" : ""}`}
      title={fullText(choice)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      <span class="aa-pick-tick" aria-hidden="true">
        {isPicked ? "✓" : ""}
      </span>
      <span class="aa-pick-text">
        <span class="aa-pick-name">
          {choice.name}
          {choice.note ? <span class="aa-pick-note">{choice.note}</span> : null}
        </span>
        <span class="aa-pick-id">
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
  if (problem) return <span class="aa-pick-empty">Couldn't read the {words.many}</span>;
  if (!choices) return <span class="aa-pick-empty">Reading the {words.many}…</span>;
  if (!choices.length) return <span class="aa-pick-empty">{words.none}</span>;
  if (!picked) return <span class="aa-pick-empty">Pick a {words.one}</span>;
  return (
    <span class="aa-pick-text">
      <span class="aa-pick-name">
        {picked.name}
        {picked.note ? <span class="aa-pick-note">{picked.note}</span> : null}
      </span>
      <span class="aa-pick-id">
        <code>{picked.id}</code>
        {picked.about ? <span> · {picked.about}</span> : null}
      </span>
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
    <div class={`aa-pick${isOpen ? " aa-open" : ""}`} ref={box}>
      <span class="aa-pick-label" id={`${listId}-label`}>
        {words.label}
      </span>
      <button
        ref={field}
        class="aa-pick-field"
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
        <span class="aa-pick-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {isOpen ? (
        <div class="aa-pick-pop">
          <input
            ref={search}
            class="aa-pick-search"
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
          <ul class="aa-pick-list" id={listId} role="listbox" aria-label={words.label}>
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
            <p class="aa-pick-count">
              {query.trim() ? `${shown.length} of ${all.length}` : `${all.length}`}{" "}
              {all.length === 1 ? words.one : words.many}
            </p>
          ) : (
            <p class="aa-pick-nothing">
              No {words.one} matches “{query.trim()}”. Try part of its name or its ID.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

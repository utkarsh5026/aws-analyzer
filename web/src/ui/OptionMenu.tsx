/**
 * A pick from a list, drawn by the page: a button that says what's picked and opens its options in a small box. Use it
 * in place of a <select>, whose open list is the browser's own and can't be styled. An option can carry a mark, a sign
 * at its right end and a line that says more, and a long list has a search box. The arrow keys and a letter move in it,
 * Enter picks, and Esc, Tab or a press outside closes it.
 */

import { Check, ChevronDown, type LucideIcon } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { stepTo } from "../lib/choices";
import { groupsFound, type MenuGroup, type MenuOption, needsSearch } from "../lib/menu";
import { Icon } from "./Icon";
import { FLOATING, useFloating } from "./useFloating";
import { useOutsidePress } from "./useOutsidePress";

/** An open menu's box: its border, corners and shadow, over the page. */
export const MENU_BOX = [
  FLOATING,
  "tw:p-1.25 tw:border tw:border-solid tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:[box-shadow:0_18px_44px_-14px_rgba(20,32,28,.38)] tw:motion-safe:[animation:aa-rise_.16s_ease-out]",
].join(" ");
/** A line of a menu; the one pointed at or reached with the keys is tinted by its own rule. */
export const MENU_LINE = [
  "aa-om-line tw:flex tw:items-center tw:gap-2 tw:w-full tw:min-h-7.5 tw:px-2.25 tw:py-1 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:font-sans! tw:text-[.86rem]! tw:leading-[1.35]! tw:font-normal tw:text-left tw:text-ink!",
  "tw:cursor-pointer",
].join(" ");
/** What tells a line apart, at its right end. */
export const MENU_SIGN = "tw:font-mono tw:text-[.78rem] tw:font-normal tw:text-muted";
export const MENU_TITLE = [
  "tw:flex tw:items-center tw:gap-1.75 tw:px-2.25 tw:pt-1.25 tw:pb-1 tw:text-[.76rem] tw:font-semibold tw:text-ink",
].join(" ");
/** A group, a hairline between it and the one before. */
export const MENU_GROUP = [
  "tw:[&+&]:mt-1.25 tw:[&+&]:pt-1.25 tw:[&+&]:border-0 tw:[&+&]:border-t tw:[&+&]:border-solid tw:[&+&]:border-line",
].join(" ");
const FACE = [
  "aa-om tw:flex tw:items-center tw:gap-2 tw:max-w-full tw:min-w-0 tw:h-8.5 tw:pl-2.75 tw:pr-2 tw:py-0 tw:border",
  "tw:border-solid tw:rounded-lg tw:font-sans! tw:font-normal tw:text-[.84rem]! tw:text-ink! tw:whitespace-nowrap",
  "tw:cursor-pointer tw:[&:hover:not(:disabled)]:bg-paper-2 tw:disabled:opacity-60 tw:disabled:cursor-default",
  "tw:[&[aria-expanded=true]]:bg-paper-2 tw:[&[aria-expanded=true]]:border-muted",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
].join(" ");
const HOLDER = ["aa-om-holder tw:relative tw:inline-block tw:flex-none tw:align-middle tw:max-w-full tw:min-w-0"].join(
  " ",
);
const BOXED = "tw:border-line-2 tw:bg-page";
const BARE = "tw:h-7 tw:border-transparent tw:[background:none]";
const NAME = "tw:font-mono tw:text-[.94em]";
const FOOT = [
  "tw:mt-1.25 tw:mb-0 tw:mx-0 tw:px-2.25 tw:pt-2 tw:pb-1 tw:border-0 tw:border-t tw:border-solid tw:border-line",
  "tw:text-[.78rem] tw:leading-[1.45] tw:text-muted",
].join(" ");
const FIND = [
  "aa-om-find tw:sticky tw:-top-1.25 tw:z-1 tw:block tw:w-full tw:box-border tw:h-8.5 tw:mb-1.25 tw:px-2.25 tw:border-0",
  "tw:border-b tw:border-solid tw:border-line tw:rounded-none tw:bg-surface tw:font-sans tw:text-[.86rem]! tw:text-ink",
  "tw:[outline:none]! tw:placeholder:text-muted",
].join(" ");
const LINES = ".aa-om-line";
const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
/** The columns of a wide menu: ↓ goes down a row, → along it. */
const COLUMNS = 2;
const IS_LETTER = /^\S$/;

interface OptionMenuProps {
  value: string;
  groups: MenuGroup[];
  /** What's being picked, for a screen reader and on hover. */
  label: string;
  onPick: (value: string) => void;
  /** How wide the open box is, as utilities; as wide as its options need without it. */
  boxClass?: string;
  /** Whether a group's options are laid out two to a row. */
  isWide?: boolean;
  /** An icon beside a group's title, by the title. */
  icons?: Record<string, LucideIcon>;
  /** What's drawn before an option: a service's icon, a status's dot. */
  markOf?: (option: MenuOption) => ComponentChildren;
  /** A sentence under the options about the one pointed at. */
  about?: (value: string) => string;
  /** Drawn inside a field that has the border. */
  isBare?: boolean;
  /** The button's own look, in place of a box's. */
  faceClass?: string;
  /** What the button says before what's picked: 'Database'. */
  prefix?: string;
  /** The button's place in the layout: 'tw:w-full' to fill its column. */
  holderClass?: string;
  /** Whether a long list has a search box; false where typing in one would only be in the way. */
  canFind?: boolean;
  id?: string;
  disabled?: boolean;
}

interface LineProps {
  option: MenuOption;
  mark: ComponentChildren;
  isPicked: boolean;
  /** Whether Enter in the search box picks it. */
  isFirst: boolean;
  onPick: () => void;
}

function Line({ option, mark, isPicked, isFirst, onPick }: LineProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-label={option.words}
      aria-checked={isPicked}
      tabIndex={-1}
      data-value={option.value}
      class={`${MENU_LINE} tw:focus:bg-paper-2 tw:focus:[outline:none] ${isFirst ? "tw:bg-paper-2" : ""}`}
      onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
      onClick={onPick}
    >
      {mark}
      <span class="tw:flex-1 tw:min-w-0">
        <span
          class={`tw:block tw:[overflow-wrap:anywhere] ${option.isName ? NAME : ""} ${isPicked ? "tw:font-semibold" : ""}`}
        >
          {option.words}
        </span>
        {option.note ? <span class="tw:block tw:text-[.78rem] tw:text-muted">{option.note}</span> : null}
      </span>
      {option.sign ? <span class={`tw:flex-none ${MENU_SIGN}`}>{option.sign}</span> : null}
      {isPicked ? <Icon of={Check} alone size={14} /> : null}
    </button>
  );
}

interface OptionsProps extends OptionMenuProps {
  onClose: () => void;
}

/** The open box. Its focus is on the line pointed at, or in the search box of a long list. */
function Options(props: OptionsProps) {
  const { value, groups, label, onPick, boxClass = "tw:w-max tw:min-w-44 tw:max-w-[min(420px,92vw)]" } = props;
  const { isWide = false, canFind = true, icons = {}, markOf, about, onClose } = props;
  const [pointed, setPointed] = useState(value);
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const found = groupsFound(groups, typed);
  const all = found.flatMap((group) => group.options);
  const canSearch = canFind && needsSearch(groups);
  const focusOn = (at: number, isScrolled = true) => {
    const line = box.current?.querySelectorAll<HTMLButtonElement>(LINES).item(at);
    line?.focus({ preventScroll: true });
    if (isScrolled) line?.scrollIntoView({ block: "nearest" });
  };
  useFloating(box);
  useLayoutEffect(() => {
    focusOn(
      Math.max(
        0,
        all.findIndex((each) => each.value === value),
      ),
    );
    find.current?.focus({ preventScroll: true });
  }, []);

  const move = (event: KeyboardEvent, step: number) => {
    event.preventDefault();
    const lines = [...(box.current?.querySelectorAll(LINES) ?? [])];
    const now = lines.indexOf(document.activeElement as Element);
    if (canSearch && now === 0 && step < 0) find.current?.focus();
    else focusOn(stepTo(now, step, lines.length));
  };
  const jump = (letter: string) => {
    const now = all.findIndex((each) => each.value === pointed);
    const after = [...all.slice(now + 1), ...all.slice(0, now + 1)];
    const next = after.find((each) => each.words.toLowerCase().startsWith(letter.toLowerCase()));
    if (next) focusOn(all.indexOf(next));
  };
  const keyed = (event: KeyboardEvent) => {
    const isTyping = event.target === find.current;
    const step = STEPS[event.key];
    const isSideways = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const first = all[0];
    if (event.key === "Tab") onClose();
    else if (isTyping && event.key === "Enter") {
      event.preventDefault();
      if (typed.trim() && first) onPick(first.value);
    } else if (step && !(isTyping && isSideways)) move(event, isWide && !isSideways ? step * COLUMNS : step);
    else if (!isTyping && IS_LETTER.test(event.key) && !event.ctrlKey && !event.metaKey) {
      if (canSearch) find.current?.focus();
      else jump(event.key);
    }
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the keys of the menu and the search box inside it
    <div ref={box} class={`aa-om-box ${MENU_BOX} ${boxClass}`} popover="manual" onKeyDown={keyed}>
      {canSearch ? (
        <input
          ref={find}
          class={FIND}
          type="text"
          aria-label={`Find in ${label}`}
          placeholder="Find…"
          autocomplete="off"
          spellcheck={false}
          value={typed}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
      ) : null}
      <div
        role="menu"
        tabIndex={-1}
        aria-label={label}
        onFocusIn={(event) => setPointed((event.target as HTMLElement).dataset.value ?? pointed)}
      >
        {found.map((group, at) => (
          // biome-ignore lint/a11y/useSemanticElements: a menu's group, not a form's fieldset
          <div key={group.title || at} role="group" aria-label={group.title || undefined} class={MENU_GROUP}>
            {group.title ? (
              <div class={MENU_TITLE}>
                {icons[group.title] ? <Icon of={icons[group.title] as LucideIcon} alone size={13} /> : null}
                {group.title}
              </div>
            ) : null}
            <div class={isWide ? "tw:grid tw:grid-cols-2 tw:gap-x-0.5" : ""}>
              {group.options.map((each) => (
                <Line
                  key={each.value}
                  option={each}
                  mark={markOf?.(each)}
                  isPicked={each.value === value}
                  isFirst={typed.trim() !== "" && each === all[0]}
                  onPick={() => onPick(each.value)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {all.length ? null : <p class="tw:m-0 tw:px-2.25 tw:py-1.5 tw:text-[.82rem] tw:text-muted">Nothing matches.</p>}
      {about ? <p class={FOOT}>{about(pointed)}</p> : null}
    </div>
  );
}

const ESCAPE = "Escape";

export function OptionMenu(props: OptionMenuProps) {
  const { value, groups, label, onPick, isBare = false, faceClass, prefix, id, disabled = false, markOf } = props;
  const { holderClass = "" } = props;
  const [isOpen, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picked = groups.flatMap((group) => group.options).find((each) => each.value === value);
  const words = picked?.short ?? picked?.words ?? value;
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  useOutsidePress(holder, isOpen, () => setOpen(false));
  useLayoutEffect(() => {
    if (!isOpen) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== ESCAPE) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", pressed, true);
    return () => window.removeEventListener("keydown", pressed, true);
  }, [isOpen]);
  const openWithArrow = (event: KeyboardEvent) => {
    if (isOpen || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(true);
  };
  return (
    <div ref={holder} class={`${HOLDER} ${holderClass}`}>
      <button
        ref={button}
        id={id}
        type="button"
        class={`${faceClass ?? `${FACE} ${isBare ? BARE : BOXED}`} ${holderClass ? "tw:w-full" : ""}`}
        aria-label={`${label}: ${picked?.words ?? value}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={label}
        disabled={disabled}
        onClick={() => setOpen(!isOpen)}
        onKeyDown={openWithArrow}
      >
        {picked && markOf ? markOf(picked) : null}
        {prefix ? <span class="tw:text-muted">{prefix}</span> : null}
        <span class={`aa-om-picked tw:min-w-0 tw:truncate ${picked?.isName ? NAME : ""}`}>{words}</span>
        <ChevronDown class="tw:flex-none tw:ml-auto tw:text-muted" size={13} aria-hidden="true" />
      </button>
      {isOpen ? (
        <Options
          {...props}
          onClose={close}
          onPick={(next) => {
            close();
            onPick(next);
          }}
        />
      ) : null}
    </div>
  );
}

const LABELLED = "aa-om-labelled tw:inline-flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:text-[.84rem] tw:text-muted";

/** A menu with its label written before it: 'Sort [Newest first]'. */
export function LabelledMenu({ class: look = LABELLED, ...menu }: OptionMenuProps & { class?: string }) {
  return (
    <span class={look}>
      <span aria-hidden="true">{menu.label}</span>
      <OptionMenu {...menu} />
    </span>
  );
}

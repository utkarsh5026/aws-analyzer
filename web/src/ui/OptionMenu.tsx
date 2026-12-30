/**
 * A pick from a short list, drawn by the page: a button that says what's picked and opens its options in a small box,
 * grouped, each with its sign. Use it in place of a <select>, whose open list is the browser's own and can't be styled.
 * The arrow keys and a letter move in it, Enter picks, and Esc, Tab or a press outside closes it.
 */

import { Check, ChevronDown, type LucideIcon } from "lucide-preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { stepTo } from "../lib/choices";
import type { MenuGroup, MenuOption } from "../lib/comparisons";
import { Popup } from "./chat/Popup";
import { Icon } from "./Icon";

/** A line of a menu; the one pointed at or reached with the keys is tinted by its own rule. */
export const MENU_LINE = [
  "aa-om-line tw:flex tw:items-center tw:gap-2 tw:w-full tw:h-7.5 tw:px-2.25 tw:py-0 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:font-sans tw:text-[.86rem] tw:text-left tw:text-ink tw:cursor-pointer",
].join(" ");
/** What tells a line apart, at its right end. */
export const MENU_SIGN = "tw:font-mono tw:text-[.78rem] tw:font-normal tw:text-muted";
export const MENU_TITLE = [
  "tw:flex tw:items-center tw:gap-1.75 tw:px-2.25 tw:pt-1.25 tw:pb-1 tw:text-[.76rem] tw:font-semibold",
].join(" ");
/** A group, a hairline between it and the one before. */
export const MENU_GROUP =
  "tw:[&+&]:mt-1.25 tw:[&+&]:pt-1.25 tw:[&+&]:border-0 tw:[&+&]:border-t tw:[&+&]:border-solid tw:[&+&]:border-line";
const FACE = [
  "aa-om tw:flex tw:items-center tw:gap-2 tw:h-8.5 tw:pl-2.75 tw:pr-2 tw:py-0 tw:border tw:border-solid tw:rounded-lg",
  "tw:font-sans tw:text-[.84rem] tw:text-ink tw:whitespace-nowrap tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:[&[aria-expanded=true]]:bg-paper-2 tw:[&[aria-expanded=true]]:border-muted",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
].join(" ");
const BOXED = "tw:border-line-2 tw:bg-page";
const BARE = "tw:h-7 tw:border-transparent tw:[background:none]";
const FOOT = [
  "tw:mt-1.25 tw:mb-0 tw:mx-0 tw:px-2.25 tw:pt-2 tw:pb-1 tw:border-0 tw:border-t tw:border-solid tw:border-line",
  "tw:text-[.78rem] tw:leading-[1.45] tw:text-muted",
].join(" ");

interface OptionMenuProps {
  value: string;
  groups: MenuGroup[];
  /** What's being picked, for a screen reader and on hover. */
  label: string;
  onPick: (value: string) => void;
  /** How wide the open box is, as a utility. */
  boxClass?: string;
  /** Whether a group's options are laid out two to a row. */
  isWide?: boolean;
  /** An icon beside a group's title, by the title. */
  icons?: Record<string, LucideIcon>;
  /** A sentence under the options about the one pointed at. */
  about?: (value: string) => string;
  /** Drawn inside a field that has the border. */
  isBare?: boolean;
}

function Line({ option, isPicked, onPick }: { option: MenuOption; isPicked: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={isPicked}
      tabIndex={-1}
      data-value={option.value}
      class={`${MENU_LINE} tw:focus:bg-paper-2 tw:focus:[outline:none] ${isPicked ? "tw:font-semibold" : ""}`}
      onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
      onClick={onPick}
    >
      <span class="tw:flex-1">{option.words}</span>
      {isPicked ? (
        <Icon of={Check} alone size={14} />
      ) : (
        <span class={MENU_SIGN} aria-hidden="true">
          {option.sign}
        </span>
      )}
    </button>
  );
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

function Options({ value, groups, label, onPick, isWide = false, icons = {}, about, onClose }: OptionsProps) {
  const [pointed, setPointed] = useState(value);
  const box = useRef<HTMLDivElement>(null);
  const all = groups.flatMap((group) => group.options);
  const focusOn = (at: number) => {
    const lines = box.current?.querySelectorAll<HTMLButtonElement>(".aa-om-line");
    lines?.item(at)?.focus({ preventScroll: true });
  };
  useLayoutEffect(
    () =>
      focusOn(
        Math.max(
          0,
          all.findIndex((each) => each.value === value),
        ),
      ),
    [],
  );

  const keyed = (event: KeyboardEvent) => {
    const now = all.findIndex((each) => each.value === pointed);
    const step = STEPS[event.key];
    if (event.key === "Tab") onClose();
    else if (step) {
      event.preventDefault();
      focusOn(stepTo(now, step, all.length));
    } else if (/^\S$/.test(event.key)) {
      const letter = event.key.toLowerCase();
      const after = [...all.slice(now + 1), ...all.slice(0, now + 1)];
      const next = after.find((each) => each.words.toLowerCase().startsWith(letter));
      if (next) focusOn(all.indexOf(next));
    }
  };
  return (
    <div
      ref={box}
      role="menu"
      tabIndex={-1}
      aria-label={label}
      onKeyDown={keyed}
      onFocusIn={(event) => setPointed((event.target as HTMLElement).dataset.value ?? pointed)}
    >
      {groups.map((group, at) => (
        // biome-ignore lint/a11y/useSemanticElements: a menu's group, not a form's fieldset
        <div key={at} role="group" aria-label={group.title || undefined} class={MENU_GROUP}>
          {group.title ? (
            <div class={MENU_TITLE}>
              {icons[group.title] ? <Icon of={icons[group.title] as LucideIcon} alone size={13} /> : null}
              {group.title}
            </div>
          ) : null}
          <div class={isWide ? "tw:grid tw:grid-cols-2 tw:gap-x-0.5" : ""}>
            {group.options.map((each) => (
              <Line key={each.value} option={each} isPicked={each.value === value} onPick={() => onPick(each.value)} />
            ))}
          </div>
        </div>
      ))}
      {about ? <p class={FOOT}>{about(pointed)}</p> : null}
    </div>
  );
}

interface OptionsProps extends Omit<OptionMenuProps, "boxClass" | "isBare"> {
  onClose: () => void;
}

/** ↑ or ↓ on the closed button opens its menu, as on a <select>. */
function openWithArrow(event: KeyboardEvent): void {
  const button = event.target as HTMLElement;
  const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
  if (!isArrow || button.getAttribute("aria-expanded") !== "false") return;
  event.preventDefault();
  button.click();
}

export function OptionMenu({ boxClass = "tw:w-54", isBare = false, ...menu }: OptionMenuProps) {
  const { value, groups, label, onPick } = menu;
  const picked = groups.flatMap((group) => group.options).find((each) => each.value === value);
  const words = picked?.words ?? value;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the arrow keys of the button inside it
    <div class="tw:flex-none" onKeyDown={openWithArrow}>
      <Popup
        label={`${label}: ${words}`}
        hint={label}
        title={label}
        isMenu
        buttonClass={`${FACE} ${isBare ? BARE : BOXED}`}
        boxClass={`tw:left-0 tw:top-[calc(100%_+_6px)] tw:p-1.25 ${boxClass}`}
        face={
          <>
            {words}
            <ChevronDown class="tw:text-muted" size={13} aria-hidden="true" />
          </>
        }
      >
        {(close) => (
          <Options
            {...menu}
            onClose={close}
            onPick={(next) => {
              onPick(next);
              close();
            }}
          />
        )}
      </Popup>
    </div>
  );
}

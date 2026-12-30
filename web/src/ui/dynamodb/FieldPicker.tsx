/**
 * A box for an attribute's name that offers the table's own: a key's first, each with a value it has. Typing narrows the
 * list and Enter takes the one lit; a name that isn't in the list is taken as typed, since only some items were read.
 */

import { Check, ChevronDown, KeyRound } from "lucide-preact";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { stepTo } from "../../lib/choices";
import { bestMatch, markedName, matchingFields } from "../../lib/fieldMatch";
import type { FieldChoice } from "../../lib/queryAdvisor";
import { POP } from "../chat/Popup";
import { Icon } from "../Icon";
import { MENU_GROUP, MENU_LINE, MENU_SIGN, MENU_TITLE } from "../OptionMenu";

const LIST = [
  POP,
  "aa-ddb-fields tw:left-0 tw:top-[calc(100%_+_6px)] tw:w-80 tw:max-h-84 tw:p-1.25 tw:overflow-y-auto",
  "tw:[scrollbar-width:thin]",
].join(" ");
const KEY_TITLE = "Part of a key";
const OTHER_TITLE = "Other fields";
const MATCH = "tw:[background:none] tw:text-inherit tw:font-bold tw:underline tw:underline-offset-3";

interface FieldPickerProps {
  value: string;
  fields: FieldChoice[];
  label: string;
  placeholder: string;
  /** The box's look. */
  class: string;
  onValue: (name: string) => void;
  /** What no field is called ('any order'), offered first; missing where a field is needed. */
  none?: string | undefined;
}

interface LineProps {
  id: string;
  field: FieldChoice;
  typed: string;
  isLit: boolean;
  isPicked: boolean;
  onLight: () => void;
  onPick: () => void;
}

function FieldLine({ id, field, typed, isLit, isPicked, onLight, onPick }: LineProps) {
  const [before, match, after] = markedName(field.name, typed);
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={isLit}
      aria-label={field.name}
      tabIndex={-1}
      class={`${MENU_LINE} ${isLit ? "tw:bg-paper-2" : ""}`}
      onPointerMove={isLit ? undefined : onLight}
      onClick={onPick}
    >
      <span class="tw:grid tw:flex-none tw:w-3.5 tw:text-muted">
        {field.isKey ? <Icon of={KeyRound} alone size={13} /> : null}
      </span>
      <span class="tw:flex-none tw:max-w-[70%] tw:truncate tw:font-mono tw:text-[.82rem]">
        {before}
        {match ? <mark class={MATCH}>{match}</mark> : null}
        {after}
      </span>
      <span class={`${MENU_SIGN} tw:flex-1 tw:min-w-0 tw:text-right tw:truncate`}>{isPicked ? "" : field.example}</span>
      {isPicked ? <Icon of={Check} alone size={14} /> : null}
    </button>
  );
}

function NoneLine({
  id,
  words,
  isLit,
  isPicked,
  onLight,
  onPick,
}: Omit<LineProps, "field" | "typed"> & { words: string }) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={isLit}
      tabIndex={-1}
      class={`${MENU_LINE} ${isLit ? "tw:bg-paper-2" : ""}`}
      onPointerMove={isLit ? undefined : onLight}
      onClick={onPick}
    >
      <span class="tw:flex-1 tw:pl-5.5">{words}</span>
      {isPicked ? <Icon of={Check} alone size={14} /> : null}
    </button>
  );
}

interface ListProps extends Pick<FieldPickerProps, "value" | "none" | "label"> {
  id: string;
  found: FieldChoice[];
  typed: string;
  lit: number;
  onLight: (at: number) => void;
  onPick: (name: string) => void;
}

/** The open list. `lit` counts its lines from the top, the `none` line included. */
function FieldList({ id, found, typed, lit, value, none, label, onLight, onPick }: ListProps) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [lit]);
  const first = none === undefined ? 0 : 1;
  const groups = [
    { title: KEY_TITLE, fields: found.filter((field) => field.isKey) },
    { title: OTHER_TITLE, fields: found.filter((field) => !field.isKey) },
  ].filter((group) => group.fields.length);
  const lineOf = (at: number, name: string) => ({
    id: `${id}-${at}`,
    isLit: at === lit,
    isPicked: name === value.trim(),
    onLight: () => onLight(at),
    onPick: () => onPick(name),
  });
  return (
    <div
      ref={box}
      id={id}
      class={LIST}
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      onPointerDown={(event) => event.preventDefault()}
    >
      {none === undefined ? null : (
        <div class={MENU_GROUP}>
          <NoneLine words={none} {...lineOf(0, "")} />
        </div>
      )}
      {groups.map((group) => (
        // biome-ignore lint/a11y/useSemanticElements: a listbox's group, not a form's fieldset
        <div key={group.title} role="group" aria-label={group.title} class={MENU_GROUP}>
          <div class={MENU_TITLE}>{group.title}</div>
          {group.fields.map((field) => (
            <FieldLine
              key={field.name}
              field={field}
              typed={typed}
              {...lineOf(first + found.indexOf(field), field.name)}
            />
          ))}
        </div>
      ))}
      {found.length || !typed ? null : (
        <p class="tw:m-0 tw:px-2.25 tw:py-1.5 tw:text-[.8rem] tw:leading-[1.45] tw:text-muted">
          None of the items read have a field called <code class="tw:font-mono tw:text-ink">{typed}</code>. You can
          still use it.
        </p>
      )}
    </div>
  );
}

/** The box and its list. The line lit follows the fields as they're read, until the pointer or an arrow key moves it. */
export function FieldPicker({ value, fields, label, placeholder, class: look, onValue, none }: FieldPickerProps) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [moved, setMoved] = useState<number | null>(null);
  const offered = typed ? undefined : none;
  const found = matchingFields(fields, typed);
  const names = [...(offered === undefined ? [] : [""]), ...found.map((field) => field.name)];
  const lit = moved ?? (typed ? bestMatch(names, typed) : names.indexOf(value.trim()));
  const hasList = isOpen && (names.length > 0 || typed !== "");

  const show = (text: string) => {
    setTyped(text);
    setMoved(null);
    setOpen(true);
  };
  const type = (text: string) => {
    onValue(text);
    show(text.trim());
  };
  const pick = (name: string) => {
    onValue(name);
    setOpen(false);
  };
  const keyed = (event: KeyboardEvent) => {
    const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    const lighted = names[lit];
    if (isArrow) {
      event.preventDefault();
      if (hasList) setMoved(stepTo(lit, event.key === "ArrowDown" ? 1 : -1, names.length));
      else show("");
    } else if (event.key === "Enter" && hasList && lighted !== undefined && lighted !== value.trim()) {
      event.preventDefault();
      pick(lighted);
    } else if (event.key === "Escape" && hasList) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div class="aa-ddb-field tw:relative tw:flex tw:flex-none">
      <input
        class={`${look} tw:pr-6.5`}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={hasList}
        aria-controls={hasList ? id : undefined}
        aria-activedescendant={hasList && lit >= 0 ? `${id}-${lit}` : undefined}
        autocomplete="off"
        spellcheck={false}
        placeholder={placeholder}
        value={value}
        onPointerDown={() => (hasList ? undefined : show(""))}
        onInput={(event) => type(event.currentTarget.value)}
        onKeyDown={keyed}
        onBlur={() => setOpen(false)}
      />
      <ChevronDown
        class="tw:absolute tw:right-2.25 tw:top-[calc(50%_-_6.5px)] tw:text-muted tw:pointer-events-none"
        size={13}
        aria-hidden="true"
      />
      {hasList ? (
        <FieldList
          id={id}
          found={found}
          typed={typed}
          lit={lit}
          value={value}
          none={offered}
          label={label}
          onLight={setMoved}
          onPick={pick}
        />
      ) : null}
    </div>
  );
}

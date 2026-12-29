/**
 * Which columns a wide table shows: a search over their names, and a box to tick for each, in groups that say what a
 * column is good for (it differs from row to row, it's the same in every one, it's always empty).
 */

import { useState } from "preact/hooks";
import { counted } from "../../lib/payload/words";
import { MORE_BUTTON } from "./Value";

const LISTED_MOST = 120;
export const SMALL_BOX = [
  "tw:h-7.5 tw:w-56 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-md tw:bg-page tw:text-ink tw:text-[.82rem]",
  "tw:font-sans tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
].join(" ");
const NAMES = "tw:grid tw:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] tw:gap-x-4 tw:gap-y-0.5";
const NAME = [
  "tw:flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:font-mono tw:text-[.8rem] tw:leading-[1.7] tw:cursor-pointer",
  "tw:[&_input]:m-0 tw:[&_input]:[accent-color:var(--ink)]",
].join(" ");

export interface ColumnGroup {
  title: string;
  columns: string[];
}

interface GroupProps {
  group: ColumnGroup;
  words: string;
  shown: Set<string>;
  onToggle: (column: string) => void;
}

function Group({ group, words, shown, onToggle }: GroupProps) {
  const found = group.columns.filter((column) => column.toLowerCase().includes(words));
  if (!found.length) return null;
  return (
    <fieldset class="tw:m-0 tw:mb-3 tw:p-0 tw:border-0 tw:min-w-0">
      <legend class="tw:p-0 tw:mb-1 tw:text-[.82rem] tw:font-semibold">
        {group.title} <span class="tw:font-normal tw:text-muted">{group.columns.length.toLocaleString("en-US")}</span>
      </legend>
      <div class={NAMES}>
        {found.slice(0, LISTED_MOST).map((column) => (
          <label key={column} class={NAME} title={column}>
            <input type="checkbox" checked={shown.has(column)} onChange={() => onToggle(column)} />
            <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{column || "(empty name)"}</span>
          </label>
        ))}
      </div>
      {found.length > LISTED_MOST ? (
        <p class="tw:m-0 tw:mt-1 tw:text-[.8rem] tw:text-muted">
          {`${(found.length - LISTED_MOST).toLocaleString("en-US")} more: type part of a name.`}
        </p>
      ) : null}
    </fieldset>
  );
}

interface ColumnPickerProps {
  groups: ColumnGroup[];
  shown: string[];
  /** Whether these are columns someone picked, which can be undone. */
  isPicked: boolean;
  onChange: (columns: string[] | null) => void;
}

export function ColumnPicker({ groups, shown, isPicked, onChange }: ColumnPickerProps) {
  const [typed, setTyped] = useState("");
  const words = typed.trim().toLowerCase();
  const total = groups.reduce((sum, group) => sum + group.columns.length, 0);
  const isFound = groups.some((group) => group.columns.some((column) => column.toLowerCase().includes(words)));
  const ticked = new Set(shown);
  const toggle = (column: string) =>
    onChange(ticked.has(column) ? shown.filter((each) => each !== column) : [...shown, column]);
  return (
    <section
      class="aa-pl-columns tw:py-3 tw:border-y tw:border-line tw:font-sans tw:text-[.84rem]"
      aria-label="Which columns to show"
    >
      <div class="tw:flex tw:items-center tw:gap-3 tw:mb-2.5">
        <input
          class={SMALL_BOX}
          aria-label="Find a column"
          placeholder={`Find one of ${counted(total, "column")}`}
          value={typed}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
        <span class="tw:text-muted">
          {isPicked ? "Your pick is remembered for this table." : "Tick a column to add it."}
        </span>
        {isPicked ? (
          <button type="button" class={MORE_BUTTON} onClick={() => onChange(null)}>
            Back to the usual ones
          </button>
        ) : null}
      </div>
      <div class="tw:max-h-60 tw:overflow-y-auto">
        {groups.map((group) => (
          <Group key={group.title} group={group} words={words} shown={ticked} onToggle={toggle} />
        ))}
        {isFound ? null : <p class="tw:m-0 tw:text-muted">No column has that in its name.</p>}
      </div>
    </section>
  );
}

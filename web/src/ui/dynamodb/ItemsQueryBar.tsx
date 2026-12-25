/**
 * What the Items tab asks for, as a form: which key to ask by (the table's or an index's), its partition key and a
 * condition on its sort key, the order, and filters on other attributes. Nothing is read until Read (or Enter); a key
 * picked with nothing typed is read at once, since that only reads from the start.
 */

import { ArrowDownWideNarrow, ArrowUpNarrowWide, Plus, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { AccessPath } from "../../api/dynamodb";
import {
  FILTER_OPERATORS,
  type ItemFilter,
  type ItemsQuery,
  NO_QUERY,
  pathName,
  pathWords,
  SORT_OPERATORS,
  takesValue,
} from "../../lib/tablePage";
import { Icon } from "../Icon";
import { CHIP, GHOST, QUIET, RUN, SEG } from "../look";

/** A text box or list of the table page's forms. */
export const BOX = [
  "aa-ddb-box tw:h-8.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page tw:text-ink tw:text-[.84rem]",
  "tw:min-w-0 tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
  "tw:disabled:opacity-50",
].join(" ");
const KEY_FIELD = "aa-ddb-keyfield tw:flex tw:flex-col tw:gap-1 tw:min-w-0 tw:text-[.76rem] tw:text-muted";
const COLUMNS_LIST = "aa-ddb-columns";
const EMPTY_FILTER: ItemFilter = { attribute: "", op: "=", value: "" };

export function Operators({ value, options, label, onPick, disabled = false }: OperatorsProps) {
  return (
    <select
      class={BOX}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onPick(event.currentTarget.value)}
    >
      {Object.entries(options).map(([op, words]) => (
        <option key={op} value={op}>
          {words}
        </option>
      ))}
    </select>
  );
}

interface OperatorsProps {
  value: string;
  options: Record<string, string>;
  label: string;
  onPick: (op: string) => void;
  disabled?: boolean;
}

/** One condition as boxes: an attribute, how it compares and a value; `what` names it for a screen reader. */
export function FilterRow({ filter, onChange, onDrop, what = "filter", list = COLUMNS_LIST }: FilterRowProps) {
  return (
    <div class="aa-ddb-filter tw:flex tw:items-center tw:gap-1.5">
      <input
        class={`${BOX} tw:w-44 tw:font-mono`}
        aria-label={`Attribute to ${what} by`}
        placeholder="attribute"
        list={list}
        value={filter.attribute}
        onInput={(event) => onChange({ ...filter, attribute: event.currentTarget.value })}
      />
      <Operators
        value={filter.op}
        options={FILTER_OPERATORS}
        label={`How the ${what} compares`}
        onPick={(op) => onChange({ ...filter, op })}
      />
      {takesValue(filter.op) ? (
        <input
          class={`${BOX} tw:w-52 tw:font-mono`}
          aria-label={`Value to ${what} by`}
          placeholder="value"
          value={filter.value}
          onInput={(event) => onChange({ ...filter, value: event.currentTarget.value })}
        />
      ) : null}
      <button type="button" class={GHOST} aria-label={`Remove this ${what}`} onClick={onDrop}>
        <Icon of={X} alone />
      </button>
    </div>
  );
}

interface FilterRowProps {
  filter: ItemFilter;
  onChange: (filter: ItemFilter) => void;
  onDrop: () => void;
  what?: string;
  /** The id of the datalist its attribute box offers. */
  list?: string;
}

function PathChips({ paths, index, onPick }: { paths: AccessPath[]; index: string; onPick: (index: string) => void }) {
  if (paths.length < 2) return null;
  return (
    <fieldset class="aa-ddb-ask tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
      <legend class="tw:float-left tw:mr-1.5 tw:p-0 tw:text-muted tw:text-[.82rem] tw:leading-8">
        Ask by the key of
      </legend>
      {paths.map((path) => (
        <button
          key={path.index}
          type="button"
          class={`${CHIP}${path.index === index ? " aa-on" : ""}`}
          aria-pressed={path.index === index}
          onClick={() => onPick(path.index)}
        >
          {pathName(path)}
        </button>
      ))}
    </fieldset>
  );
}

function KeyFields({ path, draft, onDraft }: { path: AccessPath; draft: ItemsQuery; onDraft: DraftSetter }) {
  const hasPartition = draft.partition !== "";
  return (
    <>
      <label class={`${KEY_FIELD} tw:[flex:1_1_200px]`}>
        <span>
          <code class="tw:text-ink">{path.partition_key}</code>
          {`, a ${path.partition_type}`}
        </span>
        <input
          class={`${BOX} tw:font-mono`}
          placeholder="empty reads from the start"
          value={draft.partition}
          onInput={(event) => onDraft({ ...draft, partition: event.currentTarget.value })}
        />
      </label>
      {path.sort_key ? (
        <label class={`${KEY_FIELD} tw:[flex:1.4_1_280px]`}>
          <span>
            <code class="tw:text-ink">{path.sort_key}</code>
            {`, a ${path.sort_type}`}
          </span>
          <span class="tw:flex tw:gap-1.5">
            <Operators
              value={draft.op}
              options={SORT_OPERATORS}
              label={`How ${path.sort_key} compares`}
              disabled={!hasPartition}
              onPick={(op) => onDraft({ ...draft, op })}
            />
            <input
              class={`${BOX} tw:flex-1 tw:font-mono`}
              aria-label={`${path.sort_key} value`}
              placeholder={hasPartition ? "any" : `needs a ${path.partition_key} first`}
              disabled={!hasPartition}
              value={draft.sort}
              onInput={(event) => onDraft({ ...draft, sort: event.currentTarget.value })}
            />
          </span>
        </label>
      ) : null}
    </>
  );
}

type DraftSetter = (draft: ItemsQuery) => void;

function OrderButton({ draft, onDraft }: { draft: ItemsQuery; onDraft: DraftSetter }) {
  return (
    <button
      type="button"
      class={`${GHOST} tw:[&]:h-8.5 tw:inline-flex tw:items-center tw:gap-1.5`}
      disabled={draft.partition === ""}
      title="Which end of the sort key comes first"
      onClick={() => onDraft({ ...draft, isDescending: !draft.isDescending })}
    >
      <Icon of={draft.isDescending ? ArrowDownWideNarrow : ArrowUpNarrowWide} />
      {draft.isDescending ? "Highest first" : "Lowest first"}
    </button>
  );
}

/** Where to read from when no partition key is given: the start, or a few items from each part of the table. */
function StartPicker({ isSpread, onPick }: { isSpread: boolean; onPick: (isSpread: boolean) => void }) {
  const choices = [
    { isSpread: false, label: "From the start", title: "The first items, then the next: neighbours share keys" },
    { isSpread: true, label: "Spread across", title: "A few items from each part of the table: a fairer look at it" },
  ];
  return (
    <fieldset class={`${SEG} aa-ddb-start`} aria-label="Where to read from">
      {choices.map((choice) => (
        <button
          key={choice.label}
          type="button"
          class={choice.isSpread === isSpread ? "aa-on" : ""}
          aria-pressed={choice.isSpread === isSpread}
          title={choice.title}
          onClick={() => onPick(choice.isSpread)}
        >
          {choice.label}
        </button>
      ))}
    </fieldset>
  );
}

/** A query without what was left half typed: a filter with no attribute, or one missing its value. */
function finished(draft: ItemsQuery): ItemsQuery {
  const filters = draft.filters
    .map((filter) => ({ ...filter, attribute: filter.attribute.trim() }))
    .filter((filter) => filter.attribute && (filter.value !== "" || !takesValue(filter.op)));
  return { ...draft, isSpread: draft.isSpread && !draft.partition, filters };
}

interface ItemsQueryBarProps {
  paths: AccessPath[];
  query: ItemsQuery;
  /** The attributes seen so far, offered as a filter is typed. */
  columns: string[];
  onAsk: (query: ItemsQuery) => void;
}

/** The form, starting from `query`; the page draws a new one (by its key) when the address asks for something else. */
export function ItemsQueryBar({ paths, query, columns, onAsk }: ItemsQueryBarProps) {
  const [draft, setDraft] = useState(query);
  const path = paths.find((each) => each.index === draft.index) ?? (paths[0] as AccessPath);
  const setFilter = (at: number, filter: ItemFilter) =>
    setDraft({ ...draft, filters: draft.filters.map((each, index) => (index === at ? filter : each)) });
  const ask = (event: Event) => {
    event.preventDefault();
    onAsk(finished(draft));
  };
  return (
    <form class="aa-ddb-query tw:flex tw:flex-col tw:gap-2.5" onSubmit={ask}>
      <PathChips
        paths={paths}
        index={path.index}
        onPick={(index) => onAsk(finished({ ...NO_QUERY, index, filters: draft.filters }))}
      />
      <div class="tw:flex tw:flex-wrap tw:items-end tw:gap-2.5">
        <KeyFields path={path} draft={draft} onDraft={setDraft} />
        {path.sort_key ? <OrderButton draft={draft} onDraft={setDraft} /> : null}
        <button type="submit" class={`${RUN} tw:h-8.5`}>
          Read
        </button>
      </div>
      {draft.filters.map((filter, at) => (
        <FilterRow
          key={at}
          filter={filter}
          onChange={(changed) => setFilter(at, changed)}
          onDrop={() => setDraft({ ...draft, filters: draft.filters.filter((_, index) => index !== at) })}
        />
      ))}
      <div class="tw:flex tw:items-center tw:gap-3">
        <button
          type="button"
          class={`${GHOST} tw:inline-flex tw:items-center`}
          onClick={() => setDraft({ ...draft, filters: [...draft.filters, EMPTY_FILTER] })}
        >
          <Icon of={Plus} />
          Add a filter
        </button>
        {draft.partition ? null : (
          <StartPicker isSpread={draft.isSpread} onPick={(isSpread) => onAsk(finished({ ...draft, isSpread }))} />
        )}
        <span class={QUIET}>{draft.filters.length ? FILTER_NOTE : pathWords(path)}</span>
      </div>
      <datalist id={COLUMNS_LIST}>
        {columns.map((column) => (
          <option key={column} value={column} />
        ))}
      </datalist>
    </form>
  );
}

const FILTER_NOTE = "DynamoDB filters after it reads, so a filter shows fewer items but doesn't read fewer.";

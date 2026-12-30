/**
 * What the Items tab asks for, as a form: which key to ask by (the table's or an index's), its partition key and a
 * condition on its sort key, the order, and filters on other attributes. Nothing is read until Read (or Enter); a key
 * picked with nothing typed is read at once, since that only reads from the start.
 */

import { ArrowDownWideNarrow, ArrowUpNarrowWide, Plus, X } from "lucide-preact";
import type { ComponentProps } from "preact";
import { useState } from "preact/hooks";
import type { AccessPath } from "../../api/dynamodb";
import { FILTER_COMPARISONS, SORT_COMPARISONS } from "../../lib/comparisons";
import { type MenuOption, oneGroup } from "../../lib/menu";
import type { FieldChoice } from "../../lib/queryAdvisor";
import { type ItemFilter, type ItemsQuery, NO_QUERY, pathName, takesValue } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { GHOST, QUIET, RUN } from "../look";
import { OptionMenu } from "../OptionMenu";
import { FieldPicker } from "./FieldPicker";

/** A text box or list of the table page's forms. */
export const BOX = [
  "aa-ddb-box tw:h-8.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page tw:text-ink tw:text-[.84rem]",
  "tw:min-w-0 tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
  "tw:disabled:opacity-50",
].join(" ");
const KEY_FIELD = [
  "aa-ddb-keyfield tw:flex tw:items-center tw:gap-1.5 tw:h-8.5 tw:pl-2.5 tw:pr-1 tw:min-w-0 tw:box-border",
  "tw:border tw:border-line-2 tw:rounded-lg tw:bg-page tw:text-[.84rem]",
  "tw:has-[input:focus-visible]:[outline:2px_solid_var(--focus)] tw:has-[input:focus-visible]:[outline-offset:1px]",
].join(" ");
/** A box inside a field that has the border. */
const BARE = [
  "aa-ddb-box tw:h-7 tw:px-1.5 tw:border-0 tw:rounded-md tw:bg-transparent tw:text-ink tw:text-[.84rem] tw:min-w-0",
  "tw:focus-visible:[outline:none]",
].join(" ");
/** Says what type a key takes to a screen reader, and on hover: the box has no room for it. */
const HIDDEN = "tw:absolute tw:w-px tw:h-px tw:overflow-hidden tw:[clip-path:inset(50%)]";
const EMPTY_FILTER: ItemFilter = { attribute: "", op: "=", value: "" };

/** One condition as boxes: an attribute, how it compares and a value; `what` names it for a screen reader. */
export function FilterRow({ filter, fields, onChange, onDrop, what = "filter", compare }: FilterRowProps) {
  const example = fields.find((field) => field.name === filter.attribute.trim())?.example;
  return (
    <div class="aa-ddb-filter tw:flex tw:items-center tw:gap-1.5 tw:min-w-0">
      <FieldPicker
        class={`${BOX} tw:w-44 tw:font-mono`}
        label={`Attribute to ${what} by`}
        placeholder="attribute"
        fields={fields}
        value={filter.attribute}
        onValue={(attribute) => onChange({ ...filter, attribute })}
      />
      <OptionMenu
        groups={FILTER_COMPARISONS}
        {...compare}
        value={filter.op}
        label={`How the ${what} compares`}
        onPick={(op) => onChange({ ...filter, op })}
      />
      {takesValue(filter.op) ? (
        <input
          class={`${BOX} tw:w-52 tw:font-mono`}
          aria-label={`Value to ${what} by`}
          placeholder={example ? `such as ${example}` : "value"}
          value={filter.value}
          onInput={(event) => onChange({ ...filter, value: event.currentTarget.value })}
        />
      ) : null}
      {onDrop ? (
        <button type="button" class={`${GHOST} tw:flex-none`} aria-label={`Remove this ${what}`} onClick={onDrop}>
          <Icon of={X} alone />
        </button>
      ) : null}
    </div>
  );
}

interface FilterRowProps {
  filter: ItemFilter;
  onChange: (filter: ItemFilter) => void;
  /** Takes the row away; missing for one that has to stay. */
  onDrop?: (() => void) | undefined;
  what?: string;
  /** The attributes its box offers. */
  fields: FieldChoice[];
  /** How its comparisons are laid out, when not as a filter's. */
  compare?: Pick<ComponentProps<typeof OptionMenu>, "groups" | "icons" | "about" | "isWide" | "boxClass">;
}

function pathOption(path: AccessPath): MenuOption {
  const order = path.sort_key ? `, in ${path.sort_key} order` : "";
  const words = `${pathName(path)}, by ${path.partition_key}`;
  return { value: path.index, words, sign: "", note: `Give ${path.partition_key} to get its items${order}` };
}

/** The table's key or an index's, to ask by. */
function PathPicker({ paths, index, onPick }: { paths: AccessPath[]; index: string; onPick: (index: string) => void }) {
  if (paths.length < 2) return null;
  return (
    <OptionMenu label="Which key to ask by" value={index} groups={oneGroup(paths.map(pathOption))} onPick={onPick} />
  );
}

function KeyName({ name, type }: { name: string; type: string }) {
  return (
    <span class="tw:relative tw:flex-none" title={`${name}, a ${type}`}>
      <code class="tw:font-mono tw:text-[.82rem] tw:text-muted">{name}</code>
      <span class={HIDDEN}>{`, a ${type}`}</span>
    </span>
  );
}

function KeyFields({ path, draft, onDraft }: { path: AccessPath; draft: ItemsQuery; onDraft: DraftSetter }) {
  const hasPartition = draft.partition !== "";
  return (
    <>
      <label class={`${KEY_FIELD} tw:[flex:1_1_200px]`}>
        <KeyName name={path.partition_key} type={path.partition_type} />
        <input
          class={`${BARE} tw:flex-1 tw:font-mono`}
          placeholder="any value, from the start"
          value={draft.partition}
          onInput={(event) => onDraft({ ...draft, partition: event.currentTarget.value })}
        />
      </label>
      {path.sort_key && hasPartition ? (
        <div class={`${KEY_FIELD} tw:[flex:1.4_1_280px]`}>
          <KeyName name={path.sort_key} type={path.sort_type} />
          <span class="tw:flex tw:flex-1 tw:gap-1 tw:min-w-0">
            <OptionMenu
              isBare
              value={draft.op}
              groups={SORT_COMPARISONS}
              label={`How ${path.sort_key} compares`}
              onPick={(op) => onDraft({ ...draft, op })}
            />
            <input
              class={`${BARE} tw:flex-1 tw:font-mono`}
              aria-label={`${path.sort_key} value`}
              placeholder="any"
              value={draft.sort}
              onInput={(event) => onDraft({ ...draft, sort: event.currentTarget.value })}
            />
          </span>
        </div>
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
      title="Which end of the sort key comes first"
      onClick={() => onDraft({ ...draft, isDescending: !draft.isDescending })}
    >
      <Icon of={draft.isDescending ? ArrowDownWideNarrow : ArrowUpNarrowWide} />
      {draft.isDescending ? "Highest first" : "Lowest first"}
    </button>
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
  /** The attributes seen so far, offered for a filter. */
  fields: FieldChoice[];
  onAsk: (query: ItemsQuery) => void;
}

/** The form, starting from `query`; the page draws a new one (by its key) when the address asks for something else. */
export function ItemsQueryBar({ paths, query, fields, onAsk }: ItemsQueryBarProps) {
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
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <PathPicker
          paths={paths}
          index={path.index}
          onPick={(index) => onAsk(finished({ ...NO_QUERY, index, filters: draft.filters }))}
        />
        <KeyFields path={path} draft={draft} onDraft={setDraft} />
        {path.sort_key && draft.partition ? <OrderButton draft={draft} onDraft={setDraft} /> : null}
        <button
          type="button"
          class={`${GHOST} tw:[&]:h-8.5 tw:inline-flex tw:items-center`}
          onClick={() => setDraft({ ...draft, filters: [...draft.filters, EMPTY_FILTER] })}
        >
          <Icon of={Plus} />
          Filter
        </button>
        <button type="submit" class={`${RUN} tw:h-8.5`}>
          Read
        </button>
      </div>
      {draft.filters.map((filter, at) => (
        <FilterRow
          key={at}
          filter={filter}
          fields={fields}
          onChange={(changed) => setFilter(at, changed)}
          onDrop={() => setDraft({ ...draft, filters: draft.filters.filter((_, index) => index !== at) })}
        />
      ))}
      {draft.filters.length ? <span class={QUIET}>{FILTER_NOTE}</span> : null}
    </form>
  );
}

const FILTER_NOTE = "DynamoDB filters after it reads, so a filter shows fewer items but doesn't read fewer.";

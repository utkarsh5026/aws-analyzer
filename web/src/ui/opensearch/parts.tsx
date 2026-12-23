/** What the tabs of an OpenSearch store's page share: an index's status pill, the index they're on, their form look. */

import type { PageIndex, StorePage } from "../../api/opensearch";
import { B_NOTE, PILL } from "../look";
import { Unread } from "./OverviewTab";

export const OPTION = [
  "aa-os-option tw:flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.84rem]",
  "tw:[&_:is(select,input)]:py-1 tw:[&_:is(select,input)]:px-2 tw:[&_:is(select,input)]:border",
  "tw:[&_:is(select,input)]:border-line-2 tw:[&_:is(select,input)]:rounded-lg tw:[&_:is(select,input)]:bg-surface",
  "tw:[&_:is(select,input)]:text-ink tw:[&_:is(select,input)]:text-[.84rem]",
].join(" ");

export const SETTINGS = [
  "aa-os-settings tw:m-0 tw:text-[.82rem] tw:[&_div]:flex tw:[&_div]:justify-between tw:[&_div]:gap-3",
  "tw:[&_div]:py-1.5 tw:[&_div+div]:border-t tw:[&_div+div]:border-line tw:[&_dt]:text-muted",
  "tw:[&_dt]:whitespace-nowrap tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:min-w-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");

export function IndexPill({ index }: { index: PageIndex }) {
  const { label, tone, why } = index.status;
  return (
    <span class={`${PILL} aa-tone-${tone}`} title={why || undefined}>
      {label}
    </span>
  );
}

interface IndexSelectProps {
  indexes: PageIndex[];
  value: string;
  onPick: (index: string) => void;
}

/** The index a tab is about, picked from the store's. One the address names but the list left out stays picked. */
export function IndexSelect({ indexes, value, onPick }: IndexSelectProps) {
  const isListed = indexes.some((index) => index.name === value);
  return (
    <label class={OPTION}>
      Index
      <select value={value} onChange={(event) => onPick(event.currentTarget.value)}>
        {indexes.map((index) => (
          <option key={index.name} value={index.name}>
            {index.name}
          </option>
        ))}
        {isListed || !value ? null : <option value={value}>{value}</option>}
      </select>
    </label>
  );
}

/** What a tab about an index says when there's none to be about. */
export function NoIndex({ page }: { page: StorePage }) {
  if (page.unread.length) return <Unread page={page} />;
  return <p class={B_NOTE}>There's no index here yet, so there's nothing to show.</p>;
}

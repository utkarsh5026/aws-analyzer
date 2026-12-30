/** What the tabs of an OpenSearch store's page share: an index's status pill, the index they're on, their form look. */

import type { PageIndex, StorePage } from "../../api/opensearch";
import { countWords } from "../../lib/apiPage";
import { oneGroup, plainOption, withPicked } from "../../lib/menu";
import { B_NOTE, PILL } from "../look";
import { LabelledMenu } from "../OptionMenu";
import { Unread } from "./OverviewTab";

export const OPTION = [
  "aa-os-option tw:flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.84rem]",
  "tw:[&_input]:py-1 tw:[&_input]:px-2 tw:[&_input]:border",
  "tw:[&_input]:border-line-2 tw:[&_input]:rounded-lg tw:[&_input]:bg-surface",
  "tw:[&_input]:text-ink tw:[&_input]:text-[.84rem]",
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
  const options = indexes.map((index) => ({
    ...plainOption(index.name, index.name, index.documents === null ? "" : countWords(index.documents)),
    isName: true,
    note: index.vectors || "No vectors",
  }));
  return <LabelledMenu label="Index" value={value} groups={withPicked(oneGroup(options), value)} onPick={onPick} />;
}

/** What a tab about an index says when there's none to be about. */
export function NoIndex({ page }: { page: StorePage }) {
  if (page.unread.length) return <Unread page={page} />;
  return <p class={B_NOTE}>There's no index here yet, so there's nothing to show.</p>;
}

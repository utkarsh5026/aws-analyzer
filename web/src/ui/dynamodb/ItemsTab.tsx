/**
 * A table's Items tab: what to ask for (ItemsQueryBar), the items as rows (ItemsGrid), and the one clicked whole beside
 * them (ItemPanel). Without a partition key it reads from the start or a few items from each part of the table, and
 * counts every item exactly when asked (CountItems). What's asked and what's open are in the address, so reload, back
 * and a bookmark show the same items.
 */

import { RotateCw } from "lucide-preact";
import type { ItemsPage, TablePage } from "../../api/dynamodb";
import { CopyButton } from "../../blocks/actions";
import type { Route } from "../../lib/route";
import { type ItemsQuery, itemsAddress, itemsQueryOf, itemsRoute } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { CountItems } from "./CountItems";
import { ItemPanel } from "./ItemPanel";
import { columnsOf, Foot, ItemsGrid, readingWords, useMore } from "./ItemsGrid";
import { ItemsQueryBar } from "./ItemsQueryBar";

function emptyWords(query: ItemsQuery, hasMore: boolean): string {
  if (hasMore) return "None of the items read so far match. Read on, or ask by a key, which reads only what matches.";
  if (query.filters.length)
    return "No item matches. Quote a number to match it as text ('42'), and check the attribute's name.";
  return query.partition ? "No item has that key. Keys match exactly, capitals included." : "The table is empty.";
}

/** The Items tab of `page`'s table, asking for what `route` says. */
export function ItemsTab({ page, route }: { page: TablePage; route: Route }) {
  const { name, ttl_attribute: ttlAttribute } = page.table;
  const query = itemsQueryOf(route.args);
  const open = route.args.item ?? "";
  const asked = itemsAddress(name, query);
  const first = useRead<ItemsPage>(asked);
  const more = useMore((start) => itemsAddress(name, query, start), asked, first.data);
  const pages = first.data ? [first.data, ...more.pages] : [];
  const last = pages.at(-1);
  const shown = pages.reduce((total, each) => total + each.rows.length, 0);

  const ask = (next: ItemsQuery) => {
    const target = itemsRoute(name, next);
    if (itemsAddress(name, next) === asked) first.readAgain();
    else location.hash = target;
  };
  const show = (key: string) => {
    location.hash = itemsRoute(name, query, key === open ? "" : key);
  };

  return (
    <>
      <ItemsQueryBar key={asked} paths={page.paths} query={query} columns={columnsOf(pages)} onAsk={ask} />
      {first.error ? <Trouble>{first.error}</Trouble> : null}
      {!first.data && first.reading ? <Waiting service="dynamodb">{`Reading ${name}'s items…`}</Waiting> : null}
      {first.data ? (
        <div class="aa-ddb-found tw:flex tw:flex-col tw:gap-2.5">
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
            <span class={`${QUIET} aa-ddb-read`} role="status">
              {readingWords(pages)}
            </span>
            {query.partition ? null : <CountItems key={asked} page={page} query={query} />}
            <span class="tw:ml-auto" />
            {first.data.call ? <CopyButton text={first.data.call} label="Copy as cell" /> : null}
            <button type="button" class={GHOST} disabled={first.reading} onClick={first.readAgain}>
              <Icon of={RotateCw} />
              Read again
            </button>
          </div>
          <div
            class={`tw:grid tw:gap-4 tw:items-start ${open ? "tw:grid-cols-[minmax(0,1fr)_400px]" : "tw:grid-cols-1"}`}
          >
            <div class="tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0">
              {shown ? (
                <ItemsGrid pages={pages} open={open} onOpen={show} />
              ) : (
                <p class={B_NOTE}>{emptyWords(query, Boolean(last?.next))}</p>
              )}
              {query.isSpread ? (
                <span class={QUIET}>
                  A few items from each part of the table. Read from the start to page through all.
                </span>
              ) : shown || last?.next ? (
                <Foot more={more} last={last} />
              ) : null}
            </div>
            {open ? (
              <ItemPanel table={name} ttlAttribute={ttlAttribute} itemKey={open} onClose={() => show("")} />
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

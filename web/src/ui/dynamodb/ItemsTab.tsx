/**
 * A table's Items tab: what to ask for (ItemsQueryBar), and the items it finds, with the one clicked whole beside them
 * (ItemsView). Without a partition key it reads from the start or a few items from each part of the table, and
 * counts every item exactly when asked (CountItems). What's asked and what's open are in the address, so reload, back
 * and a bookmark show the same items.
 */

import { useState } from "preact/hooks";
import type { ItemsPage, TablePage } from "../../api/dynamodb";
import { fieldChoices } from "../../lib/queryAdvisor";
import type { Route } from "../../lib/route";
import { homeOf, type ItemsQuery, itemsAddress, itemsQueryOf, itemsRoute, tableKeysOf } from "../../lib/tablePage";
import { B_NOTE, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import type { MenuItem } from "../TabMenu";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";
import { CountItems } from "./CountItems";
import { columnsOf, Foot, type MoreItems, readingWords, useMore } from "./ItemsGrid";
import { ItemsQueryBar } from "./ItemsQueryBar";
import { ItemsView } from "./ItemsView";

function emptyWords(query: ItemsQuery, hasMore: boolean): string {
  if (hasMore) return "None of the items read so far match. Read on, or ask by a key, which reads only what matches.";
  if (query.filters.length)
    return "No item matches. Quote a number to match it as text ('42'), and check the attribute's name.";
  return query.partition ? "No item has that key. Keys match exactly, capitals included." : "The table is empty.";
}

const WHOLE_TABLE = "Without a key this reads every page of the table, and you pay for each item it reads.";

interface TabFootProps {
  query: ItemsQuery;
  more: MoreItems;
  last: ItemsPage | undefined;
  hasItems: boolean;
}

function TabFoot({ query, more, last, hasItems }: TabFootProps) {
  if (query.isSpread)
    return <span class={QUIET}>A few items from each part of the table. Read from the start to page through all.</span>;
  return hasItems || last?.next ? <Foot more={more} last={last} /> : null;
}

/** The Items tab of `page`'s table, asking for what `route` says. */
export function ItemsTab({ page, route }: { page: TablePage; route: Route }) {
  const { name, ttl_attribute: ttlAttribute } = page.table;
  const [showsCode, setShowsCode] = useState(false);
  const [isCounting, setCounting] = useState(false);
  const query = itemsQueryOf(route.args);
  const open = route.args.item ?? "";
  const asked = itemsAddress(name, query);
  const first = useRead<ItemsPage>(asked);
  const more = useMore((start) => itemsAddress(name, query, start), asked, first.data);
  const pages = first.data ? [first.data, ...more.pages] : [];
  const last = pages.at(-1);
  const shown = pages.reduce((total, each) => total + each.rows.length, 0);

  const fields = fieldChoices(page.paths, first.data ? { ...first.data, columns: columnsOf(pages) } : null);

  const ask = (next: ItemsQuery) => {
    const target = itemsRoute(name, next);
    if (itemsAddress(name, next) === asked) first.readAgain();
    else location.hash = target;
  };
  const show = (key: string) => {
    location.hash = itemsRoute(name, query, key === open ? "" : key);
  };

  const menu: MenuItem[] = [
    ...(first.data?.snippets?.length
      ? [{ label: showsCode ? "Hide the code" : "Code for this read", act: () => setShowsCode(!showsCode) }]
      : []),
    ...(query.partition
      ? []
      : [
          { label: query.filters.length ? "Count all that match" : "Count every item", act: () => setCounting(true) },
          {
            label: query.isSpread ? "Read from the start" : "Look across the whole table",
            act: () => ask({ ...query, isSpread: !query.isSpread }),
          },
        ]),
    { label: "Read again", act: first.readAgain, disabled: first.reading },
  ];

  return (
    <>
      {open ? null : <ItemsQueryBar key={asked} paths={page.paths} query={query} fields={fields} onAsk={ask} />}
      {first.error ? <Trouble>{first.error}</Trouble> : null}
      {!first.data && first.reading ? <Waiting service="dynamodb">{`Reading ${name}'s items…`}</Waiting> : null}
      {first.data ? (
        <div class="aa-ddb-found tw:flex tw:flex-col tw:gap-2.5">
          <ItemsView
            key={asked}
            table={name}
            ttlAttribute={ttlAttribute}
            tableKeys={tableKeysOf(page.paths)}
            home={homeOf(page)}
            pages={pages}
            open={open}
            onOpen={show}
            status={
              <>
                <span class={`${QUIET} aa-ddb-read`} role="status">
                  {readingWords(pages)}
                </span>
                <CountItems key={asked} page={page} query={query} isAsking={isCounting} onAsk={setCounting} />
              </>
            }
            menu={menu}
            above={
              showsCode && first.data.snippets?.length ? (
                <CodeTabs
                  snippets={first.data.snippets}
                  call={first.data.call}
                  note={query.partition ? "" : WHOLE_TABLE}
                />
              ) : null
            }
            empty={<p class={B_NOTE}>{emptyWords(query, Boolean(last?.next))}</p>}
            foot={<TabFoot query={query} more={more} last={last} hasItems={shown > 0} />}
          />
        </div>
      ) : null}
    </>
  );
}

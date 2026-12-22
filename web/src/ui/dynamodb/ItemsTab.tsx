/**
 * A table's Items tab: what to ask for (ItemsQueryBar), the items as rows, the key's columns first and held in place as
 * the rest scroll, More for the next page, and the one clicked whole beside them (ItemPanel). What's asked and what's
 * open are in the address, so reload, back and a bookmark show the same items.
 */

import { RotateCw } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ItemRow, ItemsPage, TablePage } from "../../api/dynamodb";
import { CopyButton } from "../../blocks/actions";
import type { Route } from "../../lib/route";
import { type ItemsQuery, itemsAddress, itemsQueryOf, itemsRoute, readWords, unitsWords } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { ItemPanel } from "./ItemPanel";
import { ItemsQueryBar } from "./ItemsQueryBar";

const SMALL_COST = 0.01;
const FRAME = [
  "aa-ddb-items tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-auto tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_72px)]",
].join(" ");
const GRID = [
  "tw:w-full tw:border-separate tw:border-spacing-0 tw:text-[.82rem]",
  "tw:[&_:is(th,td)]:px-3 tw:[&_:is(th,td)]:py-1.5 tw:[:where(&_:is(th,td))]:text-left tw:[&_:is(th,td)]:whitespace-nowrap",
  "tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-b-line tw:[&_td]:max-w-64 tw:[&_td]:overflow-hidden",
  "tw:[&_td]:text-ellipsis tw:[&_td]:font-mono tw:[&_td]:text-[.8rem]",
  "tw:[&_th]:sticky tw:[&_th]:top-0 tw:[&_th]:z-2 tw:[&_th]:bg-paper tw:[&_th]:font-semibold tw:[&_th]:text-[.78rem]",
  "tw:[&_:is(th,td):first-child]:sticky tw:[&_:is(th,td):first-child]:left-0 tw:[&_td:first-child]:z-1",
  "tw:[&_td:first-child]:bg-surface tw:[&_th:first-child]:z-3",
].join(" ");
const ROW = [
  "aa-ddb-row tw:cursor-pointer tw:hover:[&_td]:bg-paper tw:[&.aa-on_td]:bg-paper-2",
  "tw:focus-within:[&_td]:bg-paper",
].join(" ");
const KEY_BUTTON = [
  "tw:p-0 tw:border-0 tw:bg-transparent tw:text-accent tw:[font:inherit] tw:font-medium tw:cursor-pointer",
  "tw:max-w-60 tw:overflow-hidden tw:text-ellipsis tw:text-left tw:align-bottom",
].join(" ");
const NUMBER = "N";

interface MoreItems {
  pages: ItemsPage[];
  isReading: boolean;
  error: string;
  readMore: () => void;
}

/** The pages after the first, read one at a time; dropped when something else is asked (`asked`, the first's address). */
function useMore(table: string, query: ItemsQuery, asked: string, first: ItemsPage | null): MoreItems {
  const [pages, setPages] = useState<ItemsPage[]>([]);
  const [isReading, setReading] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(first);
  latest.current = first;

  useEffect(() => {
    setPages([]);
    setReading(false);
    setError("");
  }, [asked, first]);

  const readMore = async () => {
    const start = (pages.at(-1) ?? first)?.next;
    if (!start || isReading) return;
    const isCurrent = () => latest.current === first;
    setReading(true);
    setError("");
    try {
      const page = await api<ItemsPage>(itemsAddress(table, query, start));
      if (isCurrent()) setPages((read) => [...read, page]);
    } catch (problem) {
      if (isCurrent()) setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      if (isCurrent()) setReading(false);
    }
  };
  return { pages, isReading, error, readMore };
}

function columnsOf(pages: ItemsPage[]): string[] {
  return [...new Set(pages.flatMap((page) => page.columns))];
}

function Cell({ row, column }: { row: ItemRow; column: string }) {
  const cell = row.cells[column];
  if (!cell) return <td class="tw:text-muted" aria-label="not there" />;
  return (
    <td class={cell.type === NUMBER ? "tw:[&]:text-right" : ""} title={cell.text}>
      {cell.text}
    </td>
  );
}

function Row({
  row,
  columns,
  isOpen,
  onOpen,
}: {
  row: ItemRow;
  columns: string[];
  isOpen: boolean;
  onOpen: () => void;
}) {
  const [first = "", ...rest] = columns;
  return (
    <tr class={`${ROW}${isOpen ? " aa-on" : ""}`} onClick={onOpen}>
      <td>
        <button type="button" class={KEY_BUTTON} aria-pressed={isOpen} title={row.cells[first]?.text}>
          {row.cells[first]?.text ?? "open"}
        </button>
      </td>
      {rest.map((column) => (
        <Cell key={column} row={row} column={column} />
      ))}
    </tr>
  );
}

function ItemsGrid({ pages, open, onOpen }: { pages: ItemsPage[]; open: string; onOpen: (key: string) => void }) {
  const columns = columnsOf(pages);
  const rows = pages.flatMap((page) => page.rows);
  const keys = new Set(pages[0]?.keys);
  const numbers = new Set(
    columns.filter((column) => rows.every((row) => (row.cells[column]?.type ?? NUMBER) === NUMBER)),
  );
  return (
    <div class={FRAME}>
      <table class={GRID}>
        <thead>
          <tr>
            {columns.map((column, at) => (
              <th key={column} scope="col" class={at && numbers.has(column) ? "tw:[&]:text-right" : ""}>
                {column}
                {keys.has(column) ? <span class="tw:ml-1 tw:text-muted tw:font-normal">key</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.key} row={row} columns={columns} isOpen={row.key === open} onOpen={() => onOpen(row.key)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What was read and what it cost: '50 items · 1 read unit', with the dollars once they're worth a cent. */
function readingWords(pages: ItemsPage[]): string {
  const sum = (of: (page: ItemsPage) => number) => pages.reduce((total, page) => total + of(page), 0);
  const units = sum((page) => page.read_units);
  const cost = sum((page) => page.cost ?? 0);
  const words = [
    readWords(
      sum((page) => page.rows.length),
      sum((page) => page.scanned),
    ),
  ];
  words.push(`${unitsWords(units)} read unit${units === 1 ? "" : "s"}`);
  if (cost >= SMALL_COST) words.push(`$${cost.toFixed(2)}`);
  return words.join(" · ");
}

function emptyWords(query: ItemsQuery, hasMore: boolean): string {
  if (hasMore) return "None of the items read so far match. Read on, or ask by a key, which reads only what matches.";
  if (query.filters.length)
    return "No item matches. Quote a number to match it as text ('42'), and check the attribute's name.";
  return query.partition ? "No item has that key. Keys match exactly, capitals included." : "The table is empty.";
}

function Foot({ more, last }: { more: MoreItems; last: ItemsPage | undefined }) {
  return (
    <div class="tw:flex tw:items-center tw:gap-3">
      {last?.next ? (
        <button type="button" class={GHOST} disabled={more.isReading} onClick={more.readMore}>
          {more.isReading ? "Reading…" : "More items"}
        </button>
      ) : (
        <span class={QUIET}>That's all of them.</span>
      )}
      {more.error ? <span class="tw:text-bad tw:text-[.85rem]">{more.error}</span> : null}
    </div>
  );
}

/** The Items tab of `page`'s table, asking for what `route` says. */
export function ItemsTab({ page, route }: { page: TablePage; route: Route }) {
  const { name, ttl_attribute: ttlAttribute } = page.table;
  const query = itemsQueryOf(route.args);
  const open = route.args.item ?? "";
  const asked = itemsAddress(name, query);
  const first = useRead<ItemsPage>(asked);
  const more = useMore(name, query, asked, first.data);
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
          <div class="tw:flex tw:items-center tw:gap-2.5">
            <span class={`${QUIET} aa-ddb-read`} role="status">
              {readingWords(pages)}
            </span>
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
              {shown || last?.next ? <Foot more={more} last={last} /> : null}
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

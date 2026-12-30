/**
 * A table's items as rows (ItemsView draws them for the Items and PartiQL tabs and a written query): the key's columns
 * first and held in place as the rest scroll, what each item's payloads hold in a line, a click opening the item, More
 * reading on from where the last page stopped, and what it all read and cost.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ItemRow, ItemsPage } from "../../api/dynamodb";
import type { HeldItem } from "../../lib/heldItems";
import { withoutStart } from "../../lib/itemKey";
import { own } from "../../lib/payload/types";
import { humanSize } from "../../lib/progress";
import { readWords, unitsWords } from "../../lib/tablePage";
import { GHOST, QUIET } from "../look";
import { Kind } from "../payload/Kind";
import { Marked } from "../payload/Value";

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
const ROW = ["aa-ddb-row tw:cursor-pointer tw:hover:[&_td]:bg-paper", "tw:focus-within:[&_td]:bg-paper"].join(" ");
const KEY_BUTTON = [
  "tw:p-0 tw:border-0 tw:bg-transparent tw:text-accent tw:[font:inherit] tw:font-medium tw:cursor-pointer",
  "tw:max-w-60 tw:overflow-hidden tw:text-ellipsis tw:text-left tw:align-bottom",
].join(" ");
const NUMBER = "N";

export interface MoreItems {
  pages: ItemsPage[];
  isReading: boolean;
  error: string;
  readMore: () => void;
}

/**
 * The pages after `first`, read one at a time from where the last stopped (`addressAt`, given its `next`); dropped when
 * something else is asked (`asked`, the first's address).
 */
export function useMore(addressAt: (start: string) => string, asked: string, first: ItemsPage | null): MoreItems {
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
      const page = await api<ItemsPage>(addressAt(start));
      if (isCurrent()) setPages((read) => [...read, page]);
    } catch (problem) {
      if (isCurrent()) setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      if (isCurrent()) setReading(false);
    }
  };
  return { pages, isReading, error, readMore };
}

/** Every column the pages have, the key's first. */
export function columnsOf(pages: ItemsPage[]): string[] {
  return [...new Set(pages.flatMap((page) => page.columns))];
}

interface CellProps {
  row: ItemRow;
  column: string;
  held: HeldItem | null;
  /** What this column's texts all start with, left out. */
  start: string;
  words: string;
}

function Cell({ row, column, held, start, words }: CellProps) {
  const cell = own(row.cells, column);
  if (!cell) return <td class="tw:text-muted" aria-label="not there" />;
  const payload = held?.payloads.find((each) => each.name === column);
  if (payload)
    return (
      <td title={payload.summary}>
        <Kind payload={payload.payload} /> <span class="tw:font-sans tw:text-muted">{payload.summary}</span>
      </td>
    );
  return (
    <td class={cell.type === NUMBER ? "tw:[&]:text-right" : ""} title={cell.text}>
      <Marked text={withoutStart(cell.text, start)} words={words} />
    </td>
  );
}

/** The payload that says most about an item, in a line, and how many more it has. */
function Holds({ row, held }: { row: ItemRow; held: HeldItem | null }) {
  const [first] = held?.payloads ?? [];
  const more = (held?.payloads.length ?? 0) + row.left_out.length - 1;
  const others = held?.payloads.slice(1).map(({ name }) => name) ?? [];
  return (
    <td class="aa-ddb-holds tw:[&]:w-full tw:[&]:max-w-0">
      <span class="tw:flex tw:items-baseline tw:gap-2">
        {first ? (
          <>
            <span class="tw:text-muted">{first.name}</span>
            <Kind payload={first.payload} />
            <span class="tw:min-w-0 tw:font-sans tw:text-[.82rem] tw:overflow-hidden tw:text-ellipsis">
              {first.summary}
            </span>
          </>
        ) : null}
        {!first && row.left_out.length ? (
          <span class="tw:font-sans tw:text-[.82rem] tw:text-muted">{`${row.left_out[0]}, too big to read here`}</span>
        ) : null}
        {more > 0 ? (
          <span
            class="tw:font-sans tw:text-[.8rem] tw:text-muted tw:flex-none"
            title={[...others, ...row.left_out].join(", ")}
          >
            {`+${more}`}
          </span>
        ) : null}
      </span>
    </td>
  );
}

interface RowProps {
  shown: ShownItem;
  columns: string[];
  hasPayloads: boolean;
  sortKey: string;
  start: string;
  words: string;
  onOpen: () => void;
}

function Row({ shown, columns, hasPayloads, sortKey, start, words, onOpen }: RowProps) {
  const { row, held } = shown;
  const [first = "", ...rest] = row.key ? columns : ["", ...columns];
  return (
    <tr class={row.key ? ROW : "aa-ddb-row"} onClick={row.key ? onOpen : undefined}>
      {row.key ? (
        <td>
          <button type="button" class={KEY_BUTTON} title={own(row.cells, first)?.text}>
            <Marked text={own(row.cells, first)?.text ?? "open"} words={words} />
          </button>
        </td>
      ) : null}
      {rest.map((column) => (
        <Cell key={column} {...{ row, column, held, words }} start={column === sortKey ? start : ""} />
      ))}
      {hasPayloads ? <Holds row={row} held={held} /> : null}
      <td class="tw:[&]:text-right tw:text-muted">{humanSize(row.size)}</td>
    </tr>
  );
}

/** A row and what it was found to hold. */
export interface ShownItem {
  row: ItemRow;
  held: HeldItem | null;
}

interface ItemsGridProps {
  items: ShownItem[];
  /** The columns to show, the key's first. */
  columns: string[];
  keys: string[];
  /** Whether to say in a column of its own what payloads the items hold. */
  hasPayloads: boolean;
  /** The table's sort key, and what every one starts with. */
  sortKey: string;
  start: string;
  words: string;
  onOpen: (key: string) => void;
}

/** The items as rows; one that carries its key opens. */
export function ItemsGrid(props: ItemsGridProps) {
  const { items, columns, keys, hasPayloads, sortKey, start, words, onOpen } = props;
  const numbers = new Set(
    columns.filter((column) => items.every(({ row }) => (own(row.cells, column)?.type ?? NUMBER) === NUMBER)),
  );
  return (
    <div class={FRAME}>
      <table class={GRID}>
        <thead>
          <tr>
            {columns.map((column, at) => (
              <th key={column} scope="col" class={at && numbers.has(column) ? "tw:[&]:text-right" : ""}>
                {column}
                {keys.includes(column) ? <span class="tw:ml-1 tw:text-muted tw:font-normal">key</span> : null}
              </th>
            ))}
            {hasPayloads ? <th scope="col">What it holds</th> : null}
            <th scope="col" class="tw:[&]:text-right">
              Size
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((shown, at) => (
            <Row
              key={shown.row.key || at}
              {...{ shown, columns, hasPayloads, sortKey, start, words }}
              onOpen={() => onOpen(shown.row.key)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What was read and what it cost: '50 items · 1 read unit', with the dollars once they're worth a cent. */
export function readingWords(pages: ItemsPage[]): string {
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

/** More items, or that there are none left. */
export function Foot({ more, last }: { more: MoreItems; last: ItemsPage | undefined }) {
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

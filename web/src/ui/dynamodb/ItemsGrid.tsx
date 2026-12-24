/**
 * A page of a table's items as rows, for the Items and PartiQL tabs: the key's columns first and held in place as the
 * rest scroll, a click opening the item, More reading on from where the last page stopped, and what it all read and cost.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ItemRow, ItemsPage } from "../../api/dynamodb";
import { readWords, unitsWords } from "../../lib/tablePage";
import { GHOST, QUIET } from "../look";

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

function Cell({ row, column }: { row: ItemRow; column: string }) {
  const cell = row.cells[column];
  if (!cell) return <td class="tw:text-muted" aria-label="not there" />;
  return (
    <td class={cell.type === NUMBER ? "tw:[&]:text-right" : ""} title={cell.text}>
      {cell.text}
    </td>
  );
}

interface RowProps {
  row: ItemRow;
  columns: string[];
  isOpen: boolean;
  onOpen: () => void;
}

function Row({ row, columns, isOpen, onOpen }: RowProps) {
  const [first = "", ...rest] = columns;
  if (!row.key)
    return (
      <tr class="aa-ddb-row">
        {columns.map((column) => (
          <Cell key={column} row={row} column={column} />
        ))}
      </tr>
    );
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

/** The items as rows; one that carries its key opens. */
export function ItemsGrid({
  pages,
  open,
  onOpen,
}: {
  pages: ItemsPage[];
  open: string;
  onOpen: (key: string) => void;
}) {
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
          {rows.map((row, at) => (
            <Row
              key={row.key || at}
              row={row}
              columns={columns}
              isOpen={row.key === open}
              onOpen={() => onOpen(row.key)}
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

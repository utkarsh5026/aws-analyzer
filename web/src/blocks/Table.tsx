/**
 * A report's table: sorted by a click on a header (largest, newest or A to Z first, then the other way, then the
 * report's order), by what each cell stands for (bytes, dollars, seconds) rather than its text; statuses as
 * coloured pills, calls and keys in monospace (a key's folder dimmed), the tool's sentences with their calls, a
 * share as a bar, and a long table cut to its first rows until "Show all".
 */

import { createContext } from "preact";
import { useContext, useState } from "preact/hooks";
import { rowMatches } from "../lib/rowFilter";
import { B_FOLD, B_H, GHOST, PILL } from "../ui/look";
import { useFlip } from "../ui/motion";
import { WatchLineButton } from "../ui/watch/WatchButton";
import { ActionsContext, Prose } from "./actions";
import { safeHref } from "./bedrockParts";
import { HtmlCell } from "./Html";
import { cellText, nextSort, type SortState, sortedRows, splitPath } from "./table";
import type { Action, Cell, TableBlock } from "./types";

const B_NUM = "aa-b-num tw:[.aa-b-table_&]:text-right tw:[.aa-b-table_&]:whitespace-nowrap";
const B_SORT = [
  "aa-b-sort tw:p-0 tw:border-0 tw:[background:none] tw:text-inherit tw:[font:inherit]",
  "tw:[letter-spacing:inherit] tw:[text-transform:inherit] tw:cursor-pointer tw:hover:text-accent",
  "tw:motion-safe:[:where(&)]:[transition:border-color_.12s_ease,color_.12s_ease]",
].join(" ");
const B_BAR = [
  "aa-b-bar tw:block tw:h-[7px] tw:[&:is(html_*)]:mt-[7px] tw:rounded-[99px] tw:bg-paper-2",
  "tw:overflow-hidden tw:[&_span]:block tw:[&_span]:h-full tw:[&_span]:bg-accent",
].join(" ");
const B_TABLE = [
  "aa-b-table tw:w-full tw:[border-collapse:collapse] tw:text-[.88rem] tw:[&_th]:sticky tw:[&_th]:top-0",
  "tw:[&_th]:z-1 tw:[&_th]:py-1.5 tw:[&_th]:px-2.5 tw:[&_th]:border-b tw:[&_th]:border-b-line-2",
  "tw:[&_th]:bg-paper tw:[&_th]:text-muted tw:[&_th]:text-[.72rem] tw:[&_th]:font-semibold",
  "tw:[&_th]:[letter-spacing:.05em] tw:[&_th]:text-left tw:[&_th]:uppercase tw:[&_th]:whitespace-nowrap",
  "tw:[&_td]:py-[5px] tw:[&_td]:px-2.5 tw:[&_td]:border-t tw:[&_td]:border-t-line",
  "tw:[&_td]:[vertical-align:top] tw:[&_tbody_tr:first-child_td]:border-t-0",
  "tw:[&_tbody_tr:hover_td]:bg-paper",
].join(" ");

/** The words a list's filter box holds (lib/rowFilter.ts): a table shows only the rows that hold them all. */
export const RowFilterContext = createContext<string[]>([]);

const FEWEST_TO_SORT = 3;
const PERCENT = 100;

function canSort(table: TableBlock): boolean {
  return table.sortable && !table.tree && table.rows.length >= FEWEST_TO_SORT;
}

function ariaSort(state: SortState, column: number): "ascending" | "descending" | "none" {
  if (state === null || state.column !== column) return "none";
  return state.descending ? "descending" : "ascending";
}

function sortMark(state: SortState, column: number): string {
  if (state === null || state.column !== column) return "";
  return state.descending ? " ↓" : " ↑";
}

interface HeadProps {
  table: TableBlock;
  sort: SortState;
  onSort: (column: number) => void;
}

function Head({ table, sort, onSort }: HeadProps) {
  const sortable = canSort(table);
  return (
    <thead>
      <tr>
        {table.headers.map((header, column) => (
          <th
            key={header}
            scope="col"
            class={table.sort_kinds[column] === "number" ? B_NUM : undefined}
            aria-sort={sortable ? ariaSort(sort, column) : undefined}
          >
            {sortable ? (
              <button type="button" class={B_SORT} onClick={() => onSort(column)} title={`Sort by ${header}`}>
                {header}
                <span class="aa-b-sort-mark tw:text-accent">{sortMark(sort, column)}</span>
              </button>
            ) : (
              header
            )}
          </th>
        ))}
        {table.bars ? <th scope="col">{table.bar_label}</th> : null}
      </tr>
    </thead>
  );
}

function LinkCell({ text, url }: { text: string; url: string }) {
  const href = safeHref(url);
  if (!href) return <>{text}</>;
  return (
    <a class="aa-b-link tw:text-accent" href={href} target="_blank" rel="noopener noreferrer" title="Open in a new tab">
      {text}
    </a>
  );
}

/** A thing's name, a link to its page when it has one. */
function NamedCell({ text, action }: { text: string; action: Action }) {
  const page = useContext(ActionsContext).pageFor?.(action);
  if (!page) return <>{text}</>;
  return (
    <span class="tw:inline-flex tw:items-center tw:gap-2">
      <a class="aa-b-named tw:text-accent tw:font-medium" href={page} title={`Open ${text}`}>
        {text}
      </a>
      <WatchLineButton href={page} />
    </span>
  );
}

function PathCell({ text }: { text: string }) {
  const { folder, name } = splitPath(text);
  return (
    <span class="aa-b-path tw:whitespace-nowrap" title={text}>
      {folder ? <span class="aa-b-folder tw:text-muted">{folder}</span> : null}
      {name}
    </span>
  );
}

interface CellProps {
  table: TableBlock;
  cell: Cell | undefined;
  row: number;
  column: number;
}

function CellContent({ table, cell, row, column }: CellProps) {
  const prose = table.prose[String(column)]?.[row];
  if (prose) return <Prose parts={prose} />;
  if (cell !== null && typeof cell === "object" && "tone" in cell) {
    return <span class={`${PILL} aa-tone-${cell.tone}`}>{cell.text}</span>;
  }
  if (cell !== null && typeof cell === "object" && "link" in cell) return <LinkCell text={cell.text} url={cell.link} />;
  if (cell !== null && typeof cell === "object" && "action" in cell)
    return <NamedCell text={cell.text} action={cell.action} />;
  if (cell !== null && typeof cell === "object" && "html" in cell) return <HtmlCell html={cell.html} />;
  const text = cellText(cell);
  if (table.path_cols.includes(column)) return <PathCell text={text} />;
  if (table.code_cols.includes(column)) return <code>{text}</code>;
  return <>{text}</>;
}

function cellClass(table: TableBlock, row: number, column: number): string {
  const isNumber = table.sort_kinds[column] === "number" && typeof table.sort_values[row]?.[column] === "number";
  const isTreeLabel = table.tree && column === 0;
  return [isNumber ? B_NUM : "", isTreeLabel ? "aa-b-tree tw:whitespace-pre" : ""].filter(Boolean).join(" ");
}

function Bar({ share }: { share: number }) {
  const width = Math.max(0, Math.min(1, share)) * PERCENT;
  return (
    <td class="aa-b-barcell tw:w-[120px]">
      <span class={B_BAR} role="img" aria-label={`${Math.round(width)}%`}>
        <span style={{ width: `${width}%` }} />
      </span>
    </td>
  );
}

function Rows({ table, order }: { table: TableBlock; order: number[] }) {
  return (
    <tbody>
      {order.map((row) => (
        <tr key={row}>
          {table.headers.map((header, column) => (
            <td key={header} class={cellClass(table, row, column)}>
              <CellContent table={table} cell={table.rows[row]?.[column]} row={row} column={column} />
            </td>
          ))}
          {table.bars ? <Bar share={table.bars[row] ?? 0} /> : null}
        </tr>
      ))}
    </tbody>
  );
}

function NoRowMatches({ words }: { words: string[] }) {
  return <p class="aa-b-nomatch tw:my-2 tw:text-muted tw:text-[.86rem]">{`No row holds “${words.join(" ")}”.`}</p>;
}

function TableBody({ table }: { table: TableBlock }) {
  const [sort, setSort] = useState<SortState>(null);
  const [showAll, setShowAll] = useState(false);
  const words = useContext(RowFilterContext);
  const scroller = useFlip<HTMLDivElement>(sort ? `${sort.column} ${sort.descending}` : "", "tbody > tr");
  const order = sortedRows(table, sort).filter((row) => rowMatches(table, row, words));
  if (words.length && !order.length && table.rows.length) return <NoRowMatches words={words} />;
  const isCut = table.max_rows > 0 && order.length > table.max_rows && !showAll;
  const shown = isCut ? order.slice(0, table.max_rows) : order;
  const onSort = (column: number) => setSort(nextSort(sort, column, table.sort_kinds[column]));
  return (
    <>
      <div
        ref={scroller}
        class="aa-b-scroll tw:relative tw:max-h-[640px] tw:overflow-auto tw:border tw:border-line tw:rounded-[9px]"
      >
        <table class={B_TABLE}>
          <Head table={table} sort={sort} onSort={onSort} />
          <Rows table={table} order={shown} />
        </table>
      </div>
      {isCut ? (
        <button type="button" class={`${GHOST} aa-b-more tw:mt-2`} onClick={() => setShowAll(true)}>
          {`Show all ${order.length.toLocaleString()} rows`}
        </button>
      ) : null}
    </>
  );
}

/** A table under its title, folded when the report says it's a secondary view. */
export function Table({ block }: { block: TableBlock }) {
  const title = block.title_parts.length ? <Prose parts={block.title_parts} /> : null;
  if (block.collapsed) {
    return (
      <details class={B_FOLD}>
        <summary>{title ?? "Table"}</summary>
        <TableBody table={block} />
      </details>
    );
  }
  return (
    <section class="aa-b-tablebox">
      {title ? <h3 class={B_H}>{title}</h3> : null}
      <TableBody table={block} />
    </section>
  );
}

/**
 * A report's table: sorted by a click on a header (largest, newest or A to Z first, then the other way, then the
 * report's order), by what each cell stands for (bytes, dollars, seconds) rather than its text; statuses as
 * coloured pills, calls and keys in monospace (a key's folder dimmed), the tool's sentences with their calls, a
 * share as a bar, and a long table cut to its first rows until "Show all".
 */

import { useState } from "preact/hooks";
import { Prose } from "./actions";
import { safeHref } from "./bedrockParts";
import { HtmlCell } from "./Html";
import { cellText, nextSort, type SortState, sortedRows, splitPath } from "./table";
import type { Cell, TableBlock } from "./types";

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
            class={table.sort_kinds[column] === "number" ? "aa-b-num" : undefined}
            aria-sort={sortable ? ariaSort(sort, column) : undefined}
          >
            {sortable ? (
              <button type="button" class="aa-b-sort" onClick={() => onSort(column)} title={`Sort by ${header}`}>
                {header}
                <span class="aa-b-sort-mark">{sortMark(sort, column)}</span>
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
    <a class="aa-b-link" href={href} target="_blank" rel="noopener noreferrer" title="Open in a new tab">
      {text}
    </a>
  );
}

function PathCell({ text }: { text: string }) {
  const { folder, name } = splitPath(text);
  return (
    <span class="aa-b-path" title={text}>
      {folder ? <span class="aa-b-folder">{folder}</span> : null}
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
    return <span class={`aa-pill aa-tone-${cell.tone}`}>{cell.text}</span>;
  }
  if (cell !== null && typeof cell === "object" && "link" in cell) return <LinkCell text={cell.text} url={cell.link} />;
  if (cell !== null && typeof cell === "object" && "html" in cell) return <HtmlCell html={cell.html} />;
  const text = cellText(cell);
  if (table.path_cols.includes(column)) return <PathCell text={text} />;
  if (table.code_cols.includes(column)) return <code>{text}</code>;
  return <>{text}</>;
}

function cellClass(table: TableBlock, row: number, column: number): string {
  const isNumber = table.sort_kinds[column] === "number" && typeof table.sort_values[row]?.[column] === "number";
  const isTreeLabel = table.tree && column === 0;
  return [isNumber ? "aa-b-num" : "", isTreeLabel ? "aa-b-tree" : ""].filter(Boolean).join(" ");
}

function Bar({ share }: { share: number }) {
  const width = Math.max(0, Math.min(1, share)) * PERCENT;
  return (
    <td class="aa-b-barcell">
      <span class="aa-b-bar" role="img" aria-label={`${Math.round(width)}%`}>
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

function TableBody({ table }: { table: TableBlock }) {
  const [sort, setSort] = useState<SortState>(null);
  const [showAll, setShowAll] = useState(false);
  const order = sortedRows(table, sort);
  const isCut = table.max_rows > 0 && order.length > table.max_rows && !showAll;
  const shown = isCut ? order.slice(0, table.max_rows) : order;
  const onSort = (column: number) => setSort(nextSort(sort, column, table.sort_kinds[column]));
  return (
    <>
      <div class="aa-b-scroll">
        <table class="aa-b-table">
          <Head table={table} sort={sort} onSort={onSort} />
          <Rows table={table} order={shown} />
        </table>
      </div>
      {isCut ? (
        <button type="button" class="aa-ghost aa-b-more" onClick={() => setShowAll(true)}>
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
      <details class="aa-b-fold">
        <summary>{title ?? "Table"}</summary>
        <TableBody table={block} />
      </details>
    );
  }
  return (
    <section class="aa-b-tablebox">
      {title ? <h3 class="aa-b-h">{title}</h3> : null}
      <TableBody table={block} />
    </section>
  );
}

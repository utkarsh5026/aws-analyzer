/**
 * The Tables tab: every table and view of the Glue Data Catalog, the ones queries can't read first, each with how it
 * stands, its format and partitions, what its queries cost and when it changed. Kept by a chip, a database and what's
 * typed, all in the page. A line opens the table's own page.
 */

import { useState } from "preact/hooks";
import type { AthenaPage, ListedTable } from "../../api/athena";
import { changedAgo } from "../../lib/ago";
import { filterTables, glueTablePage, TABLE_CHIPS, tableCounts, valuesOf } from "../../lib/athenaPage";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { CountMenu } from "../CountMenu";
import { OV_ENTER } from "../look";
import { Nothing } from "../nim/Said";
import { VerdictPanel } from "../overview/Parts";
import { Chips, LIST, Pill, SearchBox } from "./parts";

const COLUMNS =
  "tw:grid tw:grid-cols-[minmax(0,1.5fr)_150px_90px_minmax(0,1fr)_74px_80px_90px] tw:gap-3.5 tw:items-center";
const ROW = [
  `aa-at-table ${COLUMNS} tw:py-2.5 tw:px-3.5 tw:border-t tw:border-line tw:text-ink! tw:text-[.82rem]`,
  "tw:no-underline tw:hover:bg-paper",
].join(" ");
const HEAD = [
  `${COLUMNS} tw:py-2 tw:px-3.5 tw:bg-paper tw:text-muted tw:text-[.7rem] tw:font-semibold`,
  " tw:sticky tw:top-0 tw:z-1",
].join(" ");
const NUMBER = "tw:text-right tw:[font-variant-numeric:tabular-nums]";

function partitionWords(table: ListedTable): string {
  if (table.is_view) return "a view";
  if (!table.keys.length) return "not partitioned";
  return `by ${table.keys.join(", ")}${table.projected ? " (projected)" : ""}`;
}

function TableLine({ table, window }: { table: ListedTable; window: Record<string, string> }) {
  const [database = "", ...rest] = table.name.split(".");
  return (
    <a class={ROW} href={glueTablePage(table.name, window)}>
      <span class="tw:font-mono tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        <span class="tw:text-muted">{`${database}.`}</span>
        <b class="tw:font-semibold">{rest.join(".")}</b>
      </span>
      <span>
        <Pill label={table.status} tone={table.tone} />
      </span>
      <span>{table.is_view ? "—" : table.format}</span>
      <span class="tw:text-muted tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        {partitionWords(table)}
      </span>
      <span class={NUMBER}>{table.queries}</span>
      <span class={NUMBER}>{table.cost ? monthlyMoney(table.cost) : "—"}</span>
      <span class={`${NUMBER} tw:text-muted`}>{changedAgo(table.updated) || "—"}</span>
    </a>
  );
}

/** The Tables tab; `args` are the address's, which start the database and the words typed. */
export function Tables(props: { page: AthenaPage; window: Record<string, string>; args: Record<string, string> }) {
  const { page, window, args } = props;
  const [chip, setChip] = useState("");
  const [database, setDatabase] = useState(args.database ?? "");
  const [text, setText] = useState(args.q ?? args.table ?? "");
  const kept = filterTables(page.tables, chip, database, text);
  const verdict = page.verdicts.tables;
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} asks={asksOf(page.answers.tables)} links={[]} /> : null}
      <div class={`aa-at-filters tw:flex tw:flex-wrap tw:items-center tw:gap-2 ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <SearchBox value={text} label="Search a table, a format, a partition or a folder…" onType={setText} />
        <Chips chips={TABLE_CHIPS} counts={tableCounts(page.tables)} picked={chip} onPick={setChip} />
        <CountMenu
          label="Database"
          value={database}
          options={valuesOf(page.tables.map((table) => table.database))}
          onPick={setDatabase}
        />
      </div>
      {kept.length ? (
        <div class={`aa-at-tables ${LIST} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
          <div class={HEAD}>
            <span>Table</span>
            <span>How it stands</span>
            <span>Format</span>
            <span>Partitions</span>
            <span class="tw:text-right">Queries</span>
            <span class="tw:text-right">Cost</span>
            <span class="tw:text-right">Changed</span>
          </div>
          {kept.map((table) => (
            <TableLine key={table.name} table={table} window={window} />
          ))}
        </div>
      ) : (
        <Nothing>
          {page.tables.length ? "No table matches: clear the search or pick All tables." : "The catalog has no tables."}
        </Nothing>
      )}
    </>
  );
}

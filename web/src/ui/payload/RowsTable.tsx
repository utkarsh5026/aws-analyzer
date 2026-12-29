/**
 * A list of maps as a table. A wide one shows the columns that tell its rows apart, says once what's the same in every row,
 * and leaves the rest behind Columns, where a pick is remembered; a row opens to all of its values. A long one draws a
 * page of rows at a time, and its search covers them all.
 */

import { ChevronDown, ChevronRight, Columns3 } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import { keepColumns, keptColumns } from "../../lib/payload/columnChoice";
import {
  type ColumnKinds,
  columnKinds,
  isNumeric,
  PLAIN_COLUMNS,
  type PlacedRow,
  type RowKind,
  tablesOf,
} from "../../lib/payload/shape";
import { hasParts, isBlank, own, type Payload, type Plain, type PlainMap } from "../../lib/payload/types";
import { counted, holds } from "../../lib/payload/words";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { Cell, CellLine, hasMore, isLongText, RIGHT, WholeCell } from "./Cells";
import { ColumnPicker, SMALL_BOX } from "./ColumnPicker";
import { usePickable, useReading } from "./reading";
import { MORE_BUTTON, Scalar } from "./Value";

const ROWS_AT_ONCE = 50;
const ROWS_MORE = 200;
const SAME_CHARS = 60;
const VALUES_SHOWN = 150;
const SAME_SAID = 4;
const OPEN_KINDS_ROWS = 20;

const TABLE = [
  "tw:border-collapse tw:font-mono tw:text-[.8rem] tw:[&_:is(th,td)]:py-1 tw:[&_:is(th,td)]:pl-1.5",
  "tw:[&_:is(th,td)]:pr-4 tw:[:where(&_:is(th,td))]:text-left tw:[&_:is(th,td)]:align-top",
  "tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-b-line tw:[&_:is(th,td)]:whitespace-nowrap",
  "tw:[&_th]:font-sans tw:[&_th]:font-semibold tw:[&_th]:text-[.78rem] tw:[&_th]:text-muted",
].join(" ");
const HEAD = "tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1.5 tw:mb-2 tw:font-sans tw:text-[.84rem]";
const HEAD_NAME = "tw:inline-block tw:max-w-60 tw:overflow-hidden tw:text-ellipsis tw:align-bottom";
const NOTE = "tw:m-0 tw:mb-2 tw:max-w-[92ch] tw:font-sans tw:text-[.82rem] tw:text-muted tw:[&_b]:text-ink";

interface PairProps {
  payload: Payload;
  path: string[];
  name: string;
  value: Plain;
  onOpen: () => void;
}

function Pair({ payload, path, name, value, onOpen }: PairProps) {
  const { isPicked, pick } = usePickable(payload, path, value);
  const press = () => {
    pick();
    if (hasMore(payload, path, value)) onOpen();
  };
  return (
    <button
      type="button"
      class={[
        "tw:flex tw:justify-between tw:gap-3 tw:min-w-0 tw:px-1.5 tw:py-px tw:border-0 tw:rounded-sm",
        "tw:bg-transparent tw:text-left tw:[font:inherit] tw:cursor-pointer tw:hover:bg-paper-2",
        isPicked ? "tw:bg-[var(--line-lit)]" : "",
      ].join(" ")}
      onClick={press}
    >
      <span class="tw:flex-none tw:max-w-1/2 tw:text-muted tw:overflow-hidden tw:text-ellipsis" title={name}>
        {name}
      </span>
      <span class="tw:flex tw:gap-2 tw:min-w-0 tw:text-right tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis">
        <CellLine payload={payload} path={path} value={value} />
      </span>
    </button>
  );
}

/** A row read top to bottom: every value it has, by name. */
function WholeRow({ payload, path, placed }: { payload: Payload; path: string[]; placed: PlacedRow }) {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const words = typed.trim().toLowerCase();
  const inside = [...path, String(placed.at)];
  const all = Object.entries(placed.row);
  const found = all.filter(([name, value]) => (words ? holds(name, value, words) : !isBlank(value)));
  const hidden = words ? 0 : all.length - found.length;
  return (
    <div class="aa-pl-row tw:sticky tw:left-0 tw:w-[min(100%,1100px)] tw:py-2 tw:px-2 tw:whitespace-normal">
      <div class={HEAD}>
        <strong class="tw:font-semibold">{`Row ${(placed.at + 1).toLocaleString("en-US")}, whole`}</strong>
        <span class="tw:text-muted">
          {`${counted(found.length, "value")}${hidden ? `, ${hidden.toLocaleString("en-US")} empty left out` : ""}`}
        </span>
        <input
          class={`${SMALL_BOX} tw:ml-auto`}
          aria-label="Find in this row"
          placeholder="Find in this row"
          value={typed}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
      </div>
      <div class="tw:grid tw:grid-cols-[repeat(auto-fill,minmax(230px,1fr))] tw:gap-x-6">
        {found.slice(0, VALUES_SHOWN).map(([name, value]) => (
          <Pair
            key={name}
            payload={payload}
            path={[...inside, name]}
            name={name}
            value={value}
            onOpen={() => setOpen(open === name ? null : name)}
          />
        ))}
      </div>
      {open !== null ? (
        <WholeCell
          key={open}
          payload={payload}
          path={[...inside, open]}
          name={open}
          value={own(placed.row, open) ?? null}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {found.length > VALUES_SHOWN ? (
        <p
          class={NOTE}
        >{`${(found.length - VALUES_SHOWN).toLocaleString("en-US")} more: find one by its name or value.`}</p>
      ) : null}
    </div>
  );
}

/** What a wide table leaves out: what never changes, said once, and how many columns are empty. */
function LeftOut({ kinds, first }: { kinds: ColumnKinds; first: PlainMap }) {
  const { same, empty } = kinds;
  if (!same.length && !empty.length) return null;
  const said = same
    .filter((column) => !hasParts(own(first, column)) && typeof own(first, column) !== "boolean")
    .slice(0, SAME_SAID);
  const rest = same.length - said.length;
  return (
    <p class={NOTE}>
      {same.length ? (
        <>
          <b class="tw:font-semibold">The same in every row: </b>
          {said.map((column, at) => (
            <span key={column}>
              {at ? ", " : ""}
              {column}{" "}
              <span class="tw:font-mono tw:text-[.8rem]">
                <Scalar value={own(first, column) ?? null} most={SAME_CHARS} />
              </span>
            </span>
          ))}
          {rest ? `${said.length ? " and " : ""}${rest.toLocaleString("en-US")} more` : ""}
          {". "}
        </>
      ) : null}
      {empty.length ? (
        <>
          <b class="tw:font-semibold">Always empty: </b>
          {`${counted(empty.length, "column")}.`}
        </>
      ) : null}
    </p>
  );
}

function usePickedColumns(name: string, kinds: ColumnKinds) {
  const [picked, setPicked] = useState<string[] | null>(() => keptColumns(name, kinds.all));
  const change = (columns: string[] | null) => {
    setPicked(columns);
    keepColumns(name, columns);
  };
  return { shown: picked ?? kinds.shown, isPicked: picked !== null, change };
}

interface TableProps {
  payload: Payload;
  path: string[];
  rows: PlacedRow[];
  /** What its columns are remembered under, after the payload's own name. */
  name: string;
}

function OneTable({ payload, path, rows, name }: TableProps) {
  const { words, remembersAs } = useReading();
  const kinds = useMemo(() => columnKinds(rows.map(({ row }) => row)), [rows]);
  const { shown, isPicked, change } = usePickedColumns([remembersAs, ...path, name].join("/"), kinds);
  const [most, setMost] = useState(ROWS_AT_ONCE);
  const [typed, setTyped] = useState("");
  const [showsColumns, setShowsColumns] = useState(false);
  const [open, setOpen] = useState<OpenPlace | null>(null);
  const isWide = kinds.all.length > PLAIN_COLUMNS;
  const isLong = rows.length > ROWS_AT_ONCE;
  const typedWords = typed.trim().toLowerCase();
  const searched = typedWords || words;
  const matching = useMemo(
    () => (searched ? rows.filter(({ row }) => holds("", row, searched)) : rows),
    [rows, searched],
  );
  const listed = matching.length || typedWords ? matching : rows;
  const numeric = new Set(
    shown.filter((column) =>
      listed.slice(0, most).every(({ row }) => isBlank(own(row, column)) || isNumeric(own(row, column))),
    ),
  );
  const long = shown.filter((column) => listed.slice(0, most).some(({ row }) => isLongText(own(row, column))));
  const toggle = (place: OpenPlace) => setOpen(open?.at === place.at && open.column === place.column ? null : place);
  return (
    <div class="aa-pl-table tw:min-w-0">
      {isWide || isLong ? (
        <div class={HEAD}>
          <span>
            <strong class="tw:font-semibold">
              {counted(rows.length, "row")}
              {isWide ? `, ${counted(kinds.all.length, "column")}` : ""}
            </strong>
            {isWide ? (
              <span class="tw:text-muted">
                {isPicked
                  ? `, showing the ${shown.length} you picked`
                  : `, showing the ${shown.length} that tell rows apart`}
              </span>
            ) : null}
          </span>
          <span class="tw:ml-auto" />
          {isLong ? (
            <input
              class={SMALL_BOX}
              aria-label="Find in these rows"
              placeholder={`Find in ${counted(rows.length, "row")}`}
              value={typed}
              onInput={(event) => {
                setTyped(event.currentTarget.value);
                setMost(ROWS_AT_ONCE);
                setOpen(null);
              }}
            />
          ) : null}
          {isWide ? (
            <button
              type="button"
              class={GHOST}
              aria-expanded={showsColumns}
              onClick={() => setShowsColumns(!showsColumns)}
            >
              <Icon of={Columns3} />
              Columns
            </button>
          ) : null}
        </div>
      ) : null}
      {showsColumns ? (
        <ColumnPicker
          groups={[
            { title: "Different from row to row", columns: kinds.different },
            { title: "The same in every row", columns: kinds.same },
            { title: "Always empty", columns: kinds.empty },
          ]}
          shown={shown}
          isPicked={isPicked}
          onChange={change}
        />
      ) : null}
      {isWide ? <LeftOut kinds={kinds} first={rows[0]?.row ?? {}} /> : null}
      <div class="tw:overflow-x-auto">
        <table class={long.length ? `${TABLE} tw:w-full` : TABLE}>
          <thead>
            <tr>
              {isWide ? <th scope="col" aria-label="Open the row" /> : null}
              {shown.map((column) => (
                <th
                  key={column}
                  scope="col"
                  class={numeric.has(column) ? RIGHT : ""}
                  style={long.includes(column) ? { width: `${100 / long.length}%` } : undefined}
                >
                  <span class={`${HEAD_NAME}${long.includes(column) ? " tw:min-w-60" : ""}`} title={column}>
                    {column}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {listed.slice(0, most).map((placed) => (
              <TableRow
                key={placed.at}
                {...{ payload, path, placed, isWide, long }}
                columns={shown}
                open={open?.at === placed.at ? open : null}
                onOpen={(column) => toggle({ at: placed.at, column })}
              />
            ))}
          </tbody>
        </table>
      </div>
      {searched && listed === matching ? (
        <p
          class={NOTE}
        >{`${counted(matching.length, "row")} of ${rows.length.toLocaleString("en-US")} with “${searched}”.`}</p>
      ) : null}
      <MoreButton left={listed.length - most} onMore={() => setMost(most + ROWS_MORE)} />
    </div>
  );
}

/** Shows more of a list drawn a part at a time; nothing once it's all there. */
export function MoreButton({ left, onMore }: { left: number; onMore: () => void }) {
  if (left <= 0) return null;
  return (
    <button type="button" class={`${MORE_BUTTON} tw:mt-1.5`} onClick={onMore}>
      {`Show ${Math.min(ROWS_MORE, left)} more, ${left.toLocaleString("en-US")} left`}
    </button>
  );
}

/** What's open under a row: one of its cells, or all of it (null). */
interface OpenPlace {
  at: number;
  column: string | null;
}

interface TableRowProps {
  payload: Payload;
  path: string[];
  placed: PlacedRow;
  columns: string[];
  /** The columns of long texts, which share the spare width. */
  long: string[];
  isWide: boolean;
  open: OpenPlace | null;
  onOpen: (column: string | null) => void;
}

function TableRow({ payload, path, placed, columns, long, isWide, open, onOpen }: TableRowProps) {
  const inside = [...path, String(placed.at)];
  const isWhole = open !== null && open.column === null;
  const column = open?.column ?? null;
  return (
    <>
      <tr>
        {isWide ? (
          <td>
            <button
              type="button"
              class="tw:p-0 tw:border-0 tw:bg-transparent tw:text-muted tw:cursor-pointer tw:hover:text-ink"
              aria-expanded={isWhole}
              aria-label={`Row ${placed.at + 1}, whole`}
              onClick={() => onOpen(null)}
            >
              <Icon of={isWhole ? ChevronDown : ChevronRight} alone />
            </button>
          </td>
        ) : null}
        {columns.map((each) => (
          <Cell
            key={each}
            payload={payload}
            path={[...inside, each]}
            value={own(placed.row, each)}
            isLong={long.includes(each)}
            isOpen={column === each}
            onOpen={() => onOpen(each)}
          />
        ))}
      </tr>
      {open ? (
        <tr>
          <td colSpan={columns.length + 1} class="tw:bg-paper tw:[&]:p-0 tw:[&]:max-w-0">
            {column === null ? (
              <WholeRow payload={payload} path={path} placed={placed} />
            ) : (
              <WholeCell
                key={column}
                payload={payload}
                path={[...inside, column]}
                name={column}
                value={own(placed.row, column) ?? null}
                onClose={() => onOpen(column)}
              />
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function KindOfRow({ payload, path, kind }: { payload: Payload; path: string[]; kind: RowKind }) {
  const [isOpen, setOpen] = useState(kind.rows.length <= OPEN_KINDS_ROWS);
  return (
    <div class="tw:mt-1.5">
      <button
        type="button"
        class="tw:flex tw:items-center tw:gap-2 tw:p-0 tw:border-0 tw:bg-transparent tw:text-ink tw:font-mono tw:text-[.82rem] tw:cursor-pointer"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={isOpen ? ChevronDown : ChevronRight} alone />
        <strong class="tw:font-semibold">{kind.name}</strong>
        <span class="tw:text-muted">{counted(kind.rows.length, "row")}</span>
      </button>
      {isOpen ? (
        <div class="tw:ml-1.5 tw:pl-4 tw:py-1 tw:border-l tw:border-line">
          <OneTable payload={payload} path={path} rows={kind.rows} name={kind.name} />
        </div>
      ) : null}
    </div>
  );
}

/** Rows as a table, or a table for each kind of thing in them; null when they share too little for one. */
export function useTables(rows: PlainMap[] | null): RowKind[] {
  return useMemo(() => (rows ? tablesOf(rows) : []), [rows]);
}

export function RowsTable({ payload, path, tables }: { payload: Payload; path: string[]; tables: RowKind[] }) {
  const [only, ...others] = tables;
  if (only && !others.length) return <OneTable payload={payload} path={path} rows={only.rows} name="" />;
  return (
    <div>
      <p class={NOTE}>
        <b class="tw:font-semibold">{`${tables.length} kinds in one list`}</b>, a table for each.
      </p>
      {tables.map((kind) => (
        <KindOfRow key={kind.name} payload={payload} path={path} kind={kind} />
      ))}
    </div>
  );
}

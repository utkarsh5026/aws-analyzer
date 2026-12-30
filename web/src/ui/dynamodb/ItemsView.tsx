/**
 * The items a read found, for the Items and PartiQL tabs and a written query: a search inside their payloads, the columns
 * to show, and the rows (ItemsGrid), or a timeline when they're a log's lines (ItemTimeline); with one open, a narrow list of them (ItemsList) beside the item (ItemReader), which
 * takes the rest of the page. "/" goes to the search, up and down to the next item.
 */

import { ArrowLeft, Columns3, Search } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ItemsPage } from "../../api/dynamodb";
import { itemColumns } from "../../lib/heldItems";
import { timelineOrder } from "../../lib/itemLog";
import { among, keepLogView, keptLogView, type LogView } from "../../lib/itemsShown";
import type { Home } from "../../lib/links";
import { keepColumns, keptColumns } from "../../lib/payload/columnChoice";
import { counted } from "../../lib/payload/words";
import { Icon } from "../Icon";
import { GHOST, QUIET, SEG } from "../look";
import { MoreMenu } from "../MoreMenu";
import { ColumnPicker } from "../payload/ColumnPicker";
import { TryPayload } from "../payload/TryPayload";
import type { MenuItem } from "../TabMenu";
import { ItemReader } from "./ItemReader";
import { columnsOf, ItemsGrid, type ShownItem } from "./ItemsGrid";
import { ItemsList } from "./ItemsList";
import { ItemTimeline } from "./ItemTimeline";
import { useHeld } from "./useHeld";

const FEWEST_TO_PICK = 2;
const LOG_VIEWS: { key: LogView; label: string }[] = [
  { key: "timeline", label: "Timeline" },
  { key: "table", label: "Table" },
];
const FIND = [
  "tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:w-80 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page",
  "tw:text-muted tw:focus-within:[outline:2px_solid_var(--focus)] tw:focus-within:[outline-offset:1px]",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:p-0 tw:[&_input]:border-0 tw:[&_input]:bg-transparent",
  "tw:[&_input]:text-ink tw:[&_input]:text-[.84rem] tw:[&_input:focus-visible]:[outline:none] tw:[&_input]:font-sans",
].join(" ");
const BACK = [
  "aa-ddb-back tw:inline-flex tw:items-center tw:gap-1.5 tw:h-8 tw:max-w-full tw:p-0 tw:border-0 tw:bg-transparent",
  "tw:text-muted tw:font-sans tw:text-[.84rem] tw:text-left tw:cursor-pointer tw:hover:text-ink",
].join(" ");
const TYPED_IN = "input, textarea, select, [contenteditable]";

interface KeysHeard {
  onStep: (by: number) => void;
  onSlash: () => void;
}

/** Hears "/" and, while an item is open, up and down; never while someone types. */
function useKeys(isOpen: boolean, heard: KeysHeard): void {
  const latest = useRef(heard);
  latest.current = heard;
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof Element && event.target.closest(TYPED_IN);
      if (isTyping || event.metaKey || event.ctrlKey || event.altKey) return;
      const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (event.key === "/") latest.current.onSlash();
      else if (by && isOpen) latest.current.onStep(by);
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, [isOpen]);
}

interface ItemsViewProps {
  table: string;
  ttlAttribute: string;
  /** The table's own key. */
  tableKeys: string[];
  home: Home;
  pages: ItemsPage[];
  /** The open item's key; '' for none. */
  open: string;
  onOpen: (key: string) => void;
  /** What was read, before the search. */
  status: ComponentChildren;
  /** What else can be done with them, under the three dots. */
  menu?: MenuItem[];
  /** Shown over the rows: the code that reads them, say. */
  above?: ComponentChildren;
  /** Shown when nothing was found. */
  empty: ComponentChildren;
  foot: ComponentChildren;
  /** Whether an item opens over the list, where there's little room. */
  isNarrow?: boolean;
}

export function ItemsView(props: ItemsViewProps) {
  const {
    table,
    ttlAttribute,
    tableKeys,
    home,
    pages,
    open,
    onOpen,
    status,
    menu = [],
    above,
    empty,
    foot,
    isNarrow,
  } = props;
  const [find, setFind] = useState("");
  const [isWide, setWide] = useState(Boolean(isNarrow));
  const [comparedWith, setComparedWith] = useState<string | null>(null);
  const [panel, setPanel] = useState<"" | "columns" | "try">("");
  const [picked, setPicked] = useState<string[] | null>(() => keptColumns(table, columnsOf(pages)));
  const [view, setView] = useState<LogView>(keptLogView);
  const box = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => pages.flatMap((page) => page.rows), [pages[0], pages.length]);
  const held = useHeld(rows);
  const items = useMemo<ShownItem[]>(() => rows.map((row, at) => ({ row, held: held[at] ?? null })), [rows, held]);
  const words = find.trim().toLowerCase();
  const isRead = held.every((item) => item !== null);
  const found = words ? items.filter((item) => item.held?.searched.includes(words)) : items;
  const keys = pages[0]?.keys ?? [];
  const columns = useMemo(
    () =>
      itemColumns(
        rows,
        columnsOf(pages),
        keys,
        held.filter((item) => item !== null),
      ),
    [rows, held],
  );
  const common = useMemo(() => among(rows, tableKeys, columns.kinds.same), [rows, columns]);
  const log = isNarrow ? null : common.log;
  const isTimeline = log !== null && view === "timeline";
  const total = columns.kinds.all.length - columns.payloads.length;
  const shown = picked ?? columns.shown;

  const change = (next: string[] | null) => {
    setPicked(next);
    keepColumns(table, next);
  };
  const look = (next: LogView) => {
    setView(next);
    keepLogView(next);
    setPanel("");
  };
  const step = (by: number) => {
    const foundRows = found.map(({ row }) => row);
    const places = common.log ? timelineOrder(foundRows, tableKeys, common.log) : null;
    const listed = places ? places.map((at) => found[at] as ShownItem) : found;
    const openable = listed.filter(({ row }) => row.key);
    const next = openable[openable.findIndex(({ row }) => row.key === open) + by];
    if (next) onOpen(next.row.key);
  };
  const close = () => {
    setComparedWith(null);
    onOpen(open);
  };
  const press = (key: string) => {
    if (key === open) return;
    if (comparedWith === null) onOpen(key);
    else setComparedWith(key);
  };
  const startComparing = (name: string) => {
    const others = found.filter(({ row }) => row.key && row.key !== open);
    const alike = others.find((item) => item.held?.payloads.some((each) => each.name === name && each.payload.value));
    const any = others.find((item) => item.held?.payloads.some((each) => each.payload.value !== undefined));
    setComparedWith((alike ?? any)?.row.key ?? "");
    setWide(Boolean(isNarrow));
  };
  useKeys(Boolean(open), { onStep: step, onSlash: () => box.current?.focus() });
  useEffect(() => setComparedWith(null), [open]);

  const list = !rows.length ? (
    empty
  ) : held[0] === null ? (
    <p class={QUIET}>Reading what they hold…</p>
  ) : !found.length ? (
    <p class="aa-ddb-none tw:m-0 tw:py-2">{`Nothing read so far has “${find.trim()}”, inside payloads too.`}</p>
  ) : null;

  const matches = `${counted(found.length, "item")} with “${find.trim()}”`;
  const togglePanel = (which: "columns" | "try") => setPanel(panel === which ? "" : which);

  if (open)
    return (
      <div
        class={`aa-ddb-view tw:grid tw:items-start ${isWide ? "tw:grid-cols-[minmax(0,1fr)]" : `${common.log ? "tw:grid-cols-[320px_minmax(0,1fr)]" : "tw:grid-cols-[250px_minmax(0,1fr)]"} tw:gap-7`}`}
      >
        {isWide ? null : (
          <div class="tw:sticky tw:top-[calc(var(--bar)_+_44px)] tw:min-w-0">
            <BackButton onClick={close}>{words ? matches : counted(rows.length, "item")}</BackButton>
            <ItemsList
              items={found}
              keys={tableKeys}
              among={common}
              open={open}
              comparedWith={comparedWith ?? ""}
              words={words}
              onOpen={press}
            />
          </div>
        )}
        <ItemReader
          {...{ table, ttlAttribute, home, words, isWide }}
          itemKey={open}
          among={common}
          back={isWide ? <BackButton onClick={close}>All items</BackButton> : null}
          comparing={{ withKey: comparedWith ?? "", start: startComparing, stop: () => setComparedWith(null) }}
          onWide={isNarrow ? null : () => setWide(!isWide)}
          onStep={step}
          onFind={(text) => {
            setFind(text);
            close();
          }}
          onClose={close}
        />
      </div>
    );

  return (
    <div class="aa-ddb-view tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0">
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        {rows.length ? (
          <label class={FIND}>
            <Icon of={Search} alone />
            <input
              ref={box}
              type="search"
              aria-label="Find in these items"
              placeholder="Find in these items and their payloads"
              value={find}
              onInput={(event) => setFind(event.currentTarget.value)}
            />
          </label>
        ) : null}
        {words && isRead ? (
          <span class="aa-ddb-matches tw:text-[.85rem]" role="status">
            {matches}
          </span>
        ) : null}
        {status}
        <span class="tw:ml-auto" />
        {log ? (
          <fieldset class={SEG} aria-label="How to show the items">
            {LOG_VIEWS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                class={view === key ? "aa-on" : ""}
                aria-pressed={view === key}
                onClick={() => look(key)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        ) : null}
        {total >= FEWEST_TO_PICK && !isTimeline ? (
          <button
            type="button"
            class={GHOST}
            aria-expanded={panel === "columns"}
            onClick={() => togglePanel("columns")}
          >
            <Icon of={Columns3} />
            {shown.length < total ? `Columns, ${shown.length} of ${total}` : "Columns"}
          </button>
        ) : null}
        <MoreMenu
          label="More for these items"
          items={[...menu, { label: "Paste a payload to read", act: () => togglePanel("try") }]}
        />
      </div>
      {above}
      {panel === "try" ? <TryPayload onClose={() => setPanel("")} /> : null}
      {panel === "columns" ? (
        <ColumnPicker
          groups={[
            { title: "Different from item to item", columns: columns.kinds.different },
            { title: "The same in every item", columns: columns.kinds.same },
            { title: "Always empty", columns: columns.kinds.empty },
          ]}
          shown={shown}
          isPicked={picked !== null}
          onChange={change}
        />
      ) : null}
      {!list && log && isTimeline ? (
        <ItemTimeline items={found} keys={tableKeys} shape={log} among={common} words={words} onOpen={onOpen} />
      ) : null}
      {list ??
        (isTimeline ? null : (
          <ItemsGrid
            items={found}
            columns={[...keys, ...shown.filter((column) => !keys.includes(column))]}
            keys={keys}
            hasPayloads={held.some((item) => item?.payloads.length) || rows.some((row) => row.left_out.length)}
            sortKey={tableKeys[1] ?? ""}
            start={common.start}
            words={words}
            onOpen={onOpen}
          />
        ))}
      {foot}
    </div>
  );
}

function BackButton({ children, onClick }: { children: ComponentChildren; onClick: () => void }) {
  return (
    <button type="button" class={BACK} aria-label="Close the item" title="Back to the list (Esc)" onClick={onClick}>
      <Icon of={ArrowLeft} alone />
      {children}
    </button>
  );
}

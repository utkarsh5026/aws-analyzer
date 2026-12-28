/**
 * A folder's entries as a list that only draws the rows on screen, so a folder of 10,000 files scrolls as one of
 * ten: the name (with where it sits, when subfolders are listed too), the size, when it changed and, when
 * some aren't Standard, its storage class. A name cut short shows whole over its row while it's pointed at or focused. A click on a header sorts by it (again: the other way); while lines are picked, the headers make way for
 * the picks' bar. ↑ ↓ move through the rows (each a link, so Enter opens it), and a right-click opens a line's menu (rowMenu.ts):
 * open it in a tab of its own, copy its path, download it.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { BrowsedEntry } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { folderBelow, matchSpans, type SortColumn } from "../../lib/folder";
import { humanSize } from "../../lib/progress";
import { menuSpot, openMenu } from "../TabMenu";
import { useMinuteClock } from "../useClock";
import { hasFiles, ROWS_DRAGGED } from "./arrivals/useArrivals";
import { FileIcon } from "./FileIcon";
import { rowMenuItems } from "./rowMenu";

const S3_ROW = [
  "aa-s3-row tw:flex tw:items-center tw:h-9 tw:pt-0 tw:pr-3.5 tw:pb-0 tw:pl-2 tw:text-ink",
  "tw:text-[.88rem] tw:[.aa-s3-rows_&.aa-ticked]:bg-accent-soft tw:[.aa-s3-rows_&]:absolute",
  "tw:[.aa-s3-rows_&]:left-0 tw:[.aa-s3-rows_&]:right-0 tw:[.aa-s3-rows_&]:border-t",
  "tw:[.aa-s3-rows_&]:border-t-line tw:[.aa-s3-rows_&:is(html_*):hover]:bg-paper",
  "tw:[.aa-s3-rows_&:is(html_*):is(html_*).aa-on]:bg-accent-soft",
  "tw:[.aa-s3-rows_&:is(html_*).aa-over]:bg-accent-soft tw:[&.aa-over]:[box-shadow:inset_0_0_0_2px_var(--accent)]",
  "tw:[&.aa-cold]:text-muted",
].join(" ");
const S3_HEADER = [
  "aa-s3-header tw:bg-paper tw:[&]:text-muted tw:[&]:text-[.74rem] tw:font-semibold",
  "tw:[&.aa-picking]:h-auto tw:[&.aa-picking]:min-h-9",
  "tw:[&.aa-picking]:bg-accent-soft tw:[&.aa-picking]:border-b tw:[&.aa-picking]:border-b-accent",
  "tw:[&.aa-picking:has(.aa-bad)]:bg-bad-soft tw:[&.aa-picking:has(.aa-bad)]:border-b-bad",
].join(" ");
const S3_CHECK = [
  "aa-s3-check tw:flex-none tw:w-[15px] tw:h-[15px] tw:mt-0 tw:mr-2.5 tw:mb-0 tw:ml-0.5",
  "tw:accent-accent tw:cursor-pointer tw:[&:is(span)]:cursor-default tw:[.aa-s3-rows_&]:opacity-0",
  "tw:[.aa-s3-rows_.aa-s3-row:hover_&]:opacity-100 tw:[&:is(html_*):checked]:opacity-100",
  "tw:[&:is(html_*):focus-visible]:opacity-100",
  "tw:[.aa-s3-table:has(.aa-s3-rows_.aa-s3-check:checked)_&]:opacity-100",
].join(" ");
const S3_OPEN = [
  "aa-s3-open tw:flex-1 tw:min-w-0 tw:grid tw:grid-cols-[minmax(0,1fr)_84px_88px_92px] tw:items-center",
  "tw:gap-2.5 tw:h-full tw:text-inherit tw:no-underline",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
  "tw:[.aa-s3-header_&_button]:whitespace-nowrap tw:[.aa-s3-header_&_button]:p-0",
  "tw:[.aa-s3-header_&_button]:border-0 tw:[.aa-s3-header_&_button]:[background:none]",
  "tw:[.aa-s3-header_&_button]:text-inherit tw:[.aa-s3-header_&_button]:[font:inherit]",
  "tw:[.aa-s3-header_&_button]:[letter-spacing:inherit]",
  "tw:[.aa-s3-header_&_button]:[text-transform:inherit] tw:[.aa-s3-header_&_button]:cursor-pointer",
  "tw:[.aa-s3-header_&_button:hover]:text-accent",
  "tw:[.aa-s3-header_&_>_:is(:nth-child(2),:nth-child(3))]:text-right",
  "tw:[.aa-with-file_&]:grid-cols-[minmax(0,1fr)_68px_72px] tw:[.aa-with-file_&_>_:nth-child(4)]:hidden",
  "tw:[.aa-one-storage_&]:grid-cols-[minmax(0,1fr)_84px_88px] tw:[.aa-one-storage_&_>_:nth-child(4)]:hidden",
  "tw:[.aa-with-file_.aa-one-storage_&]:grid-cols-[minmax(0,1fr)_68px_72px]",
  "tw:[@media(max-width:640px)]:grid-cols-[minmax(0,1fr)_70px_70px]",
  "tw:[@media(max-width:640px)]:[&_>_:nth-child(4)]:hidden",
].join(" ");
const S3_FULL = [
  "aa-s3-full tw:absolute tw:-top-1 tw:left-4.5 tw:z-5 tw:w-max tw:pt-[3px] tw:pr-2 tw:pb-1 tw:pl-1.5",
  "tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink",
  "tw:leading-[1.45] tw:whitespace-normal tw:[overflow-wrap:anywhere] tw:pointer-events-none",
  "tw:[animation:aa-s3-full-in_.12s_ease-out] tw:motion-reduce:[animation:none]",
].join(" ");
const S3_NAME = [
  "aa-s3-name tw:relative tw:flex tw:items-center tw:gap-[7px] tw:min-w-0 tw:font-mono tw:text-[.84rem]",
  "tw:[font-feature-settings:'calt'_0,'liga'_0]",
].join(" ");
const S3_WHERE = [
  "aa-s3-where tw:[flex:0_1_auto] tw:min-w-0 tw:overflow-hidden tw:text-muted tw:[direction:rtl]",
  "tw:text-ellipsis tw:whitespace-nowrap",
].join(" ");
const S3_LABEL = [
  "aa-s3-label tw:[flex:0_0_auto] tw:max-w-full tw:overflow-hidden tw:text-ellipsis",
  "tw:whitespace-nowrap",
].join(" ");
const S3_CLASS = "aa-s3-class tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis";
const S3_TABLE = ["aa-s3-table tw:border tw:border-line tw:rounded-lg tw:bg-surface", "tw:overflow-hidden"].join(" ");
const S3_ROWS = "aa-s3-rows tw:relative tw:h-[max(320px,calc(100vh_-_230px))] tw:overflow-y-auto tw:[outline:none]";

const ROW_HEIGHT = 36;
const DRAWN_BEYOND = 12;
const FIRST_HEIGHT = 560;
const PAGE_ROWS = 10;
const COLUMNS: { column: SortColumn | null; label: string }[] = [
  { column: "name", label: "Name" },
  { column: "size", label: "Size" },
  { column: "modified", label: "Changed" },
  { column: null, label: "Storage" },
];
const FULL_NAME_MARGIN = 10;
const MIN_FULL_NAME_WIDTH = 160;
const KEY_STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: PAGE_ROWS, PageUp: -PAGE_ROWS };

export interface Sorting {
  column: SortColumn;
  descending: boolean;
}

export interface ListProps {
  entries: BrowsedEntry[];
  /** The folder listed, for where each entry sits when subfolders are listed too. */
  prefix: string;
  deep: boolean;
  /** The file shown beside the list. */
  picked: string;
  sorting: Sorting;
  onSort: (column: SortColumn) => void;
  /** The keys of the files new since the last visit, marked with a dot. */
  fresh: Set<string>;
  /** Where a row goes: a folder's listing, or the folder with the file beside it. */
  hrefOf: (entry: BrowsedEntry) => string;
  /** The addresses picked for a download. */
  checked: Set<string>;
  onCheck: (entry: BrowsedEntry, isChecked: boolean) => void;
  onCheckAll: (isChecked: boolean) => void;
  /** What stands in the column headers' place while lines are picked: how many, and what to do with them. */
  bar?: ComponentChildren;
  /** The search box's text: its words are marked in the names. */
  marked?: string;
  /** Rows dragged onto a folder: copies them there. None when the server may not write to S3. */
  onDropRows?: ((picks: BrowsedEntry[], folder: string) => void) | undefined;
  /** The ticked entries, which a drag of one of them takes along. */
  picks?: BrowsedEntry[];
}

function checkedOf(entries: BrowsedEntry[], checked: Set<string>): "all" | "some" | "none" {
  const count = entries.filter((entry) => checked.has(entry.uri)).length;
  if (!count) return "none";
  return count === entries.length ? "all" : "some";
}

interface HeaderProps {
  sorting: Sorting;
  onSort: (column: SortColumn) => void;
  /** 'all', 'some' or 'none' of the rows shown are picked. */
  checked: "all" | "some" | "none";
  onCheckAll: (isChecked: boolean) => void;
  canPick: boolean;
  bar?: ComponentChildren;
}

function SortButton({
  column,
  label,
  sorting,
  onSort,
}: { column: SortColumn; label: string } & Omit<HeaderProps, "checked" | "onCheckAll" | "canPick" | "bar">) {
  const isSorted = sorting.column === column;
  const direction = sorting.descending ? "largest, newest or Z first" : "smallest, oldest or A first";
  return (
    <button type="button" onClick={() => onSort(column)} title={isSorted ? `Sorted ${direction}` : `Sort by ${label}`}>
      {label}
      {isSorted ? <span aria-hidden="true">{sorting.descending ? " ↓" : " ↑"}</span> : null}
    </button>
  );
}

function Header({ sorting, onSort, checked, onCheckAll, canPick, bar }: HeaderProps) {
  return (
    <div class={`${S3_ROW} ${S3_HEADER}${bar ? " aa-picking" : ""}`}>
      {canPick ? (
        <input
          class={S3_CHECK}
          type="checkbox"
          checked={checked === "all"}
          indeterminate={checked === "some"}
          aria-label="Pick every line shown"
          onChange={(event) => onCheckAll(event.currentTarget.checked)}
        />
      ) : (
        <span class={S3_CHECK} />
      )}
      {bar ? (
        bar
      ) : (
        <div class={S3_OPEN}>
          {COLUMNS.map(({ column, label }) => (
            <span key={label}>
              {column ? <SortButton column={column} label={label} sorting={sorting} onSort={onSort} /> : label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function storageText(entry: BrowsedEntry): string {
  if (entry.kind !== "file") return "";
  return entry.storage_class === "STANDARD" ? "" : entry.storage_class.replaceAll("_", " ").toLowerCase();
}

/** '412 files', for a folder found by what it holds. */
function filesHeld(entry: BrowsedEntry): string | undefined {
  if (typeof entry.files !== "number") return undefined;
  return `${entry.files.toLocaleString("en-US")} file${entry.files === 1 ? "" : "s"}`;
}

interface RowProps {
  entry: BrowsedEntry;
  index: number;
  where: string;
  href: string;
  isPicked: boolean;
  isActive: boolean;
  isNew: boolean;
  isChecked: boolean;
  onCheck: (entry: BrowsedEntry, isChecked: boolean) => void;
  marked: string;
  /** What a drag of this row takes along: every ticked row, when it's one of them. */
  dragged: () => BrowsedEntry[];
  onDropRows?: ((picks: BrowsedEntry[], folder: string) => void) | undefined;
}

/** The rows being dragged, kept here because a page can't read what a drag carries until it's dropped. */
let inHand: BrowsedEntry[] = [];

/** A row's part in dragging: a file or folder can be picked up, and a folder or bucket can be dropped on. */
function useRowDrag({ entry, dragged, onDropRows }: RowProps) {
  const [isOver, setOver] = useState(false);
  const isPlace = entry.kind !== "file";
  const takesRows = (event: DragEvent) =>
    Boolean(event.dataTransfer?.types.includes(ROWS_DRAGGED)) && !inHand.some((pick) => pick.uri === entry.uri);
  const canDrag = Boolean(onDropRows) && entry.kind !== "bucket";
  const start = (event: DragEvent) => {
    if (!canDrag || !event.dataTransfer) return;
    inHand = dragged();
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(ROWS_DRAGGED, String(inHand.length));
    event.dataTransfer.setData("text/plain", inHand.map((pick) => pick.uri).join("\n"));
  };
  const over = (event: DragEvent) => {
    if (!isPlace || !(hasFiles(event) || takesRows(event))) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    setOver(true);
  };
  const drop = (event: DragEvent) => {
    setOver(false);
    if (!isPlace || !takesRows(event)) return;
    event.preventDefault();
    onDropRows?.(inHand, entry.uri);
  };
  return { isOver, start, over, drop, leave: () => setOver(false), folder: isPlace ? entry.uri : undefined };
}

const S3_MARK =
  "aa-s3-mark tw:[background:color-mix(in_srgb,var(--warn)_24%,transparent)] tw:text-inherit tw:rounded-[3px]";

/** A name with the search's words marked. */
function Marked({ label, text }: { label: string; text: string }) {
  const spans = text ? matchSpans(label, text) : [];
  if (!spans.length) return <>{label}</>;
  const parts: ComponentChildren[] = [];
  let at = 0;
  for (const [start, end] of spans) {
    if (start > at) parts.push(label.slice(at, start));
    parts.push(
      <mark key={start} class={S3_MARK}>
        {label.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  if (at < label.length) parts.push(label.slice(at));
  return <>{parts}</>;
}

function rowClasses({ isPicked, isActive, isNew, isChecked, entry }: RowProps): string {
  const classes = [S3_ROW, isPicked ? "aa-on" : "", isActive ? "aa-active" : "", entry.archived ? "aa-cold" : ""];
  if (isNew) classes.push("aa-new");
  if (isChecked) classes.push("aa-ticked");
  return classes.filter(Boolean).join(" ");
}

function isCut(element: Element | null): boolean {
  return Boolean(element && element.scrollWidth > element.clientWidth + 1);
}

/** How wide the whole name may be drawn over the row: to the list's right edge, when the name is cut short there. */
function fullNameWidth(name: HTMLElement): number | null {
  const isNameCut = isCut(name.querySelector(".aa-s3-label")) || isCut(name.querySelector(".aa-s3-where"));
  if (!isNameCut) return null;
  const list = name.closest(".aa-s3-rows");
  const right = list ? list.getBoundingClientRect().right : window.innerWidth;
  return Math.max(right - name.getBoundingClientRect().left - FULL_NAME_MARGIN, MIN_FULL_NAME_WIDTH);
}

function FullName({ where, label, width }: { where: string; label: string; width: number }) {
  return (
    <span class={S3_FULL} aria-hidden="true" style={{ maxWidth: `${width}px` }}>
      {where ? <span class="aa-s3-full-where tw:text-muted">{where}</span> : null}
      {label}
    </span>
  );
}

function Row(props: RowProps) {
  const { entry, index, where, href, isPicked, isNew, isChecked, onCheck, marked } = props;
  const label = entry.kind === "file" ? entry.name : `${entry.name}/`;
  const name = useRef<HTMLSpanElement>(null);
  const [fullWidth, setFullWidth] = useState<number | null>(null);
  const showFull = () => setFullWidth(name.current ? fullNameWidth(name.current) : null);
  const hideFull = () => setFullWidth(null);
  const now = useMinuteClock();
  const drag = useRowDrag(props);
  const showMenu = (event: MouseEvent) => {
    event.preventDefault();
    openMenu(menuSpot(event), rowMenuItems(entry, href), label);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dragging is a shortcut for the Copy to button
    <div
      class={`${rowClasses(props)}${drag.isOver ? " aa-over" : ""}`}
      style={{ top: `${index * ROW_HEIGHT}px` }}
      data-folder={drag.folder}
      onDragStart={drag.start}
      onDragOver={drag.over}
      onDragLeave={drag.leave}
      onDrop={drag.drop}
    >
      {entry.kind === "bucket" ? (
        <span class={S3_CHECK} />
      ) : (
        <input
          class={S3_CHECK}
          type="checkbox"
          tabindex={-1}
          checked={isChecked}
          aria-label={`Pick ${label}`}
          onChange={(event) => onCheck(entry, event.currentTarget.checked)}
        />
      )}
      <a
        class={S3_OPEN}
        href={href}
        tabindex={-1}
        data-index={index}
        aria-current={isPicked ? "true" : undefined}
        aria-label={where ? `${where}${label}` : undefined}
        onContextMenu={showMenu}
        onMouseEnter={showFull}
        onMouseLeave={hideFull}
        onFocus={showFull}
        onBlur={hideFull}
      >
        <span class={S3_NAME} ref={name}>
          <FileIcon kind={kindOf(entry)} />
          {where ? (
            <span class={S3_WHERE}>
              <bdi>{where}</bdi>
            </span>
          ) : null}
          <span class={S3_LABEL}>
            <Marked label={label} text={marked} />
          </span>
          {isNew ? (
            <span class="aa-s3-dot tw:flex-none tw:text-accent tw:text-[.6rem]" title="New since your last visit">
              ●
            </span>
          ) : null}
          {fullWidth ? <FullName where={where} label={label} width={fullWidth} /> : null}
        </span>
        <span
          class="aa-s3-size tw:text-right tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap"
          title={filesHeld(entry)}
        >
          {entry.size === null ? "" : humanSize(entry.size)}
        </span>
        <span
          class="aa-s3-age tw:text-right tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap"
          title={entry.modified ?? ""}
        >
          {changedAgo(entry.modified, now)}
        </span>
        <span class={S3_CLASS}>{storageText(entry)}</span>
      </a>
    </div>
  );
}

function drawnRange(top: number, height: number, count: number): [number, number] {
  const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - DRAWN_BEYOND);
  const last = Math.min(count, Math.ceil((top + height) / ROW_HEIGHT) + DRAWN_BEYOND);
  return [first, last];
}

function clamp(index: number, count: number): number {
  return Math.min(Math.max(index, 0), count - 1);
}

function useViewport(box: { current: HTMLElement | null }) {
  const [view, setView] = useState({ top: 0, height: FIRST_HEIGHT });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setView({ top: element.scrollTop, height: element.clientHeight || FIRST_HEIGHT });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      watcher.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);
  return view;
}

function keepInView(element: HTMLElement, index: number) {
  const top = index * ROW_HEIGHT;
  if (top < element.scrollTop) element.scrollTop = top;
  else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
    element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
  }
}

export function FileList(props: ListProps) {
  const { entries, prefix, deep, picked, sorting, onSort, hrefOf, fresh, checked, onCheck, onCheckAll, bar } = props;
  const marked = props.marked ?? "";
  const box = useRef<HTMLElement>(null);
  const view = useViewport(box);
  const [active, setActive] = useState(-1);
  const hasStorage = useMemo(() => entries.some((entry) => storageText(entry)), [entries]);
  const [first, last] = drawnRange(view.top, view.height, entries.length);

  useEffect(() => setActive(-1), [entries]);
  useEffect(() => {
    if (active < 0) return;
    box.current?.querySelector<HTMLAnchorElement>(`[data-index="${active}"]`)?.focus({ preventScroll: true });
  }, [active, first]);

  const move = (to: number) => {
    const index = clamp(to, entries.length);
    setActive(index);
    if (box.current) keepInView(box.current, index);
  };

  const keys = (event: KeyboardEvent) => {
    if (!entries.length) return;
    const step = KEY_STEPS[event.key];
    if (step !== undefined) {
      event.preventDefault();
      move((active < 0 ? -1 : active) + step);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      move(event.key === "Home" ? 0 : entries.length - 1);
      return;
    }
    const entry = entries[active];
    const isOnList = event.target === event.currentTarget;
    if (event.key === "Enter" && isOnList && entry) location.hash = hrefOf(entry);
  };

  return (
    <div class={`${S3_TABLE}${hasStorage ? "" : " aa-one-storage"}`}>
      <Header
        sorting={sorting}
        onSort={onSort}
        checked={checkedOf(entries, checked)}
        onCheckAll={onCheckAll}
        canPick={entries.some((entry) => entry.kind !== "bucket")}
        bar={bar}
      />
      <section
        ref={box}
        class={S3_ROWS}
        tabindex={0}
        aria-label="What is in this folder: ↑ ↓ move through it, Enter opens"
        onKeyDown={keys}
      >
        <div class="aa-s3-space tw:relative" style={{ height: `${entries.length * ROW_HEIGHT}px` }}>
          {entries.slice(first, last).map((entry, offset) => (
            <Row
              key={entry.key || entry.uri}
              entry={entry}
              index={first + offset}
              where={deep ? folderBelow(entry, prefix) : ""}
              href={hrefOf(entry)}
              isPicked={entry.uri === picked}
              isNew={fresh.has(entry.key)}
              isChecked={checked.has(entry.uri)}
              onCheck={onCheck}
              marked={marked}
              onDropRows={props.onDropRows}
              dragged={() => (checked.has(entry.uri) ? (props.picks ?? [entry]) : [entry])}
              isActive={first + offset === active}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

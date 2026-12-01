/**
 * A folder's entries as a list that only draws the rows on screen, so a folder of 10,000 files scrolls as one of
 * ten: the name (with where it sits, when subfolders are listed too), the size, when it changed and its storage
 * class. A name cut short shows whole over its row while it's pointed at or focused. A click on a header sorts by it (again: the other way); while lines are picked, the headers make way for
 * the picks' bar. ↑ ↓ move through the rows (each a link, so Enter opens it).
 */

import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { BrowsedEntry } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { folderBelow, type SortColumn } from "../../lib/folder";
import { humanSize } from "../../lib/progress";
import { FileIcon } from "./FileIcon";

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
    <div class={`aa-s3-row aa-s3-header${bar ? " aa-picking" : ""}`}>
      {canPick ? (
        <input
          class="aa-s3-check"
          type="checkbox"
          checked={checked === "all"}
          indeterminate={checked === "some"}
          aria-label="Pick every line shown"
          onChange={(event) => onCheckAll(event.currentTarget.checked)}
        />
      ) : (
        <span class="aa-s3-check" />
      )}
      {bar ? (
        bar
      ) : (
        <div class="aa-s3-open">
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
}

function rowClasses({ isPicked, isActive, isNew, isChecked, entry }: RowProps): string {
  const classes = ["aa-s3-row", isPicked ? "aa-on" : "", isActive ? "aa-active" : "", entry.archived ? "aa-cold" : ""];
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
    <span class="aa-s3-full" aria-hidden="true" style={{ maxWidth: `${width}px` }}>
      {where ? <span class="aa-s3-full-where">{where}</span> : null}
      {label}
    </span>
  );
}

function Row(props: RowProps) {
  const { entry, index, where, href, isPicked, isNew, isChecked, onCheck } = props;
  const label = entry.kind === "file" ? entry.name : `${entry.name}/`;
  const name = useRef<HTMLSpanElement>(null);
  const [fullWidth, setFullWidth] = useState<number | null>(null);
  const showFull = () => setFullWidth(name.current ? fullNameWidth(name.current) : null);
  const hideFull = () => setFullWidth(null);
  return (
    <div class={rowClasses(props)} style={{ top: `${index * ROW_HEIGHT}px` }}>
      {entry.kind === "bucket" ? (
        <span class="aa-s3-check" />
      ) : (
        <input
          class="aa-s3-check"
          type="checkbox"
          tabindex={-1}
          checked={isChecked}
          aria-label={`Pick ${label}`}
          onChange={(event) => onCheck(entry, event.currentTarget.checked)}
        />
      )}
      <a
        class="aa-s3-open"
        href={href}
        tabindex={-1}
        data-index={index}
        aria-current={isPicked ? "true" : undefined}
        aria-label={where ? `${where}${label}` : undefined}
        onMouseEnter={showFull}
        onMouseLeave={hideFull}
        onFocus={showFull}
        onBlur={hideFull}
      >
        <span class="aa-s3-name" ref={name}>
          <FileIcon kind={kindOf(entry)} />
          {where ? (
            <span class="aa-s3-where">
              <bdi>{where}</bdi>
            </span>
          ) : null}
          <span class="aa-s3-label">{label}</span>
          {isNew ? (
            <span class="aa-s3-dot" title="New since your last visit">
              ●
            </span>
          ) : null}
          {fullWidth ? <FullName where={where} label={label} width={fullWidth} /> : null}
        </span>
        <span class="aa-s3-size">{entry.size === null || entry.kind !== "file" ? "" : humanSize(entry.size)}</span>
        <span class="aa-s3-age" title={entry.modified ?? ""}>
          {changedAgo(entry.modified)}
        </span>
        <span class="aa-s3-class">{storageText(entry)}</span>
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
  const box = useRef<HTMLElement>(null);
  const view = useViewport(box);
  const [active, setActive] = useState(-1);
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
    <div class="aa-s3-table">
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
        class="aa-s3-rows"
        tabindex={0}
        aria-label="What is in this folder: ↑ ↓ move through it, Enter opens"
        onKeyDown={keys}
      >
        <div class="aa-s3-space" style={{ height: `${entries.length * ROW_HEIGHT}px` }}>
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
              isActive={first + offset === active}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

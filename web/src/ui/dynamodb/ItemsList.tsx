/**
 * The items beside an open one, two short lines each: what in its key tells it apart, and what the item holds. A log's
 * lines are one line each, when and what it says, under the step that wrote them. In a comparison a click picks the
 * item to compare with.
 */

import { useEffect, useMemo, useRef } from "preact/hooks";
import type { HeldItem } from "../../lib/heldItems";
import { shortIds, withoutStart } from "../../lib/itemKey";
import { type LogShape, logRuns, timeWords } from "../../lib/itemLog";
import type { Among } from "../../lib/itemsShown";
import { mostTelling } from "../../lib/payload/shape";
import { own } from "../../lib/payload/types";
import { Kind } from "../payload/Kind";
import { Marked } from "../payload/Value";
import type { ShownItem } from "./ItemsGrid";

const CELLS_SAID = 3;
const LIST = [
  "aa-ddb-list tw:max-h-[calc(100vh_-_var(--bar)_-_96px)] tw:overflow-y-auto tw:min-w-0 tw:flex tw:flex-col",
  "tw:[scrollbar-width:thin]",
].join(" ");
const LINE = [
  "aa-ddb-row tw:flex-none tw:flex tw:flex-col tw:gap-px tw:w-full tw:py-2 tw:px-2.5 tw:border-0 tw:rounded-lg",
  "tw:bg-transparent tw:text-ink tw:text-left tw:[font:inherit] tw:cursor-pointer tw:hover:bg-paper",
  "tw:[&.aa-on]:bg-paper-2 tw:[&.aa-vs]:bg-warn-soft",
].join(" ");
const LOG_LINE = [
  "aa-ddb-row tw:flex-none tw:grid tw:grid-cols-[66px_minmax(0,1fr)] tw:gap-2 tw:items-baseline tw:w-full tw:py-1",
  "tw:px-2.5 tw:border-0 tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:[font:inherit]",
  "tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-paper-2 tw:[&.aa-vs]:bg-warn-soft",
].join(" ");
const LEVEL_TEXT: Record<string, string> = { error: "tw:text-bad", warn: "tw:text-warn" };
const CLIPPED = "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";

/** What an item's key says that the others' don't: its sort key, after its partition key when that differs too. */
export function itemName({ row }: ShownItem, keys: string[]): string[] {
  return keys.map((key) => own(row.cells, key)?.text ?? "").filter(Boolean);
}

function Said({ shown, keys, same }: { shown: ShownItem; keys: string[]; same: string[] }) {
  const { row, held } = shown;
  if (held?.payloads.length) return <Payloads held={held} />;
  const others = Object.keys(row.cells).filter((name) => !keys.includes(name) && !same.includes(name));
  const said = mostTelling(others, CELLS_SAID).map((name) => `${name} ${shortIds(own(row.cells, name)?.text ?? "")}`);
  return <span class={`${CLIPPED} tw:text-[.8rem] tw:text-muted`}>{said.join(" · ")}</span>;
}

function Payloads({ held }: { held: HeldItem }) {
  const [first] = held.payloads;
  if (!first) return null;
  return (
    <span class="tw:flex tw:items-baseline tw:gap-1.5 tw:min-w-0">
      <Kind payload={first.payload} />
      <span class={`${CLIPPED} tw:text-[.8rem] tw:text-muted`}>{first.summary}</span>
    </span>
  );
}

interface ItemsListProps {
  items: ShownItem[];
  /** The table's own key. */
  keys: string[];
  among: Among;
  open: string;
  comparedWith: string;
  words: string;
  onOpen: (key: string) => void;
}

/** The log's lines as short ones, by run and step. */
function LogLines({ items, keys, log, words, press }: ListedProps & { log: LogShape }) {
  const runs = useMemo(
    () =>
      logRuns(
        items.map(({ row }) => row),
        keys,
        log,
      ),
    [items, log],
  );
  return (
    <>
      {runs.map((run) =>
        run.groups.map((group, place) => (
          <div key={`${run.id} ${group.lines[0]?.at}`} class={place ? "" : "aa-ddb-run"}>
            {!place && runs.length > 1 ? (
              <div
                class={`${CLIPPED} tw:px-2.5 tw:pt-3 tw:text-[.78rem] tw:font-semibold`}
                title={run.names.map(({ text }) => text).join(" / ")}
              >
                {timeWords(run.start)}
              </div>
            ) : null}
            {group.name ? (
              <div class="tw:flex tw:gap-2 tw:px-2.5 tw:pt-2.5 tw:pb-0.5 tw:text-[.78rem] tw:text-muted">
                <span class={CLIPPED}>{group.name}</span>
                <span class="tw:ml-auto">{group.lines.length}</span>
              </div>
            ) : null}
            {group.lines.map((line) => (
              <button key={line.at} {...press(items[line.at] as ShownItem, LOG_LINE)}>
                <span class={`tw:font-mono tw:text-[.78rem] ${LEVEL_TEXT[line.level] ?? "tw:text-muted"}`}>
                  {line.when}
                </span>
                <span class={`${CLIPPED} tw:text-[.84rem] ${LEVEL_TEXT[line.level] ?? ""}`} title={line.said}>
                  <Marked text={line.said} words={words} />
                </span>
              </button>
            ))}
          </div>
        )),
      )}
    </>
  );
}

interface Press {
  type: "button";
  class: string;
  "aria-current": boolean;
  onClick: () => void;
}

interface ListedProps {
  items: ShownItem[];
  keys: string[];
  words: string;
  /** What makes a button of an item: its class, and what a click on it does. */
  press: (shown: ShownItem, look: string) => Press;
}

function KeyLines({ items, keys, words, press, among }: ListedProps & { among: Among }) {
  const partitions = new Set(items.map(({ row }) => own(row.cells, keys[0] ?? "")?.text));
  const named = keys.length > 1 && partitions.size === 1 ? keys.slice(1) : keys;
  return (
    <>
      {items.map((shown, at) => {
        const name = itemName(shown, named);
        const last = withoutStart(name.pop() ?? "", among.start);
        return (
          <button key={shown.row.key || at} {...press(shown, LINE)}>
            <span
              class={`${CLIPPED} tw:font-mono tw:text-[.8rem] tw:font-semibold`}
              title={itemName(shown, keys).join(" / ")}
            >
              <Marked text={shortIds([...name, last].join(" / "))} words={words} />
            </span>
            <Said shown={shown} keys={keys} same={among.same} />
          </button>
        );
      })}
    </>
  );
}

export function ItemsList({ items, keys, among, open, comparedWith, words, onOpen }: ItemsListProps) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(".aa-on")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const press: ListedProps["press"] = ({ row: { key } }, look) => {
    const mark = key === open ? " aa-on" : key && key === comparedWith ? " aa-vs" : "";
    return {
      type: "button",
      class: `${look}${mark}`,
      "aria-current": key === open,
      onClick: () => onOpen(key),
    };
  };
  const drawn = { items, keys, words, press };
  return (
    <nav class={LIST} ref={list} aria-label="Items">
      {among.log ? <LogLines {...drawn} log={among.log} /> : <KeyLines {...drawn} among={among} />}
    </nav>
  );
}

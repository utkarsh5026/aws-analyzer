/**
 * The items beside an open one, two short lines each: the key that tells them apart, and what the item holds. In a
 * comparison a click picks the item to compare with.
 */

import { useEffect, useRef } from "preact/hooks";
import type { HeldItem } from "../../lib/heldItems";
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
const CLIPPED = "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";

/** What an item's key says that the others' don't: its sort key, after its partition key when that differs too. */
export function itemName({ row }: ShownItem, keys: string[]): string[] {
  return keys.map((key) => own(row.cells, key)?.text ?? "").filter(Boolean);
}

function Said({ shown, keys }: { shown: ShownItem; keys: string[] }) {
  const { row, held } = shown;
  if (held?.payloads.length) return <Payloads held={held} />;
  const others = Object.keys(row.cells).filter((name) => !keys.includes(name));
  const said = mostTelling(others, CELLS_SAID).map((name) => `${name} ${own(row.cells, name)?.text}`);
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
  open: string;
  comparedWith: string;
  words: string;
  onOpen: (key: string) => void;
}

export function ItemsList({ items, keys, open, comparedWith, words, onOpen }: ItemsListProps) {
  const list = useRef<HTMLDivElement>(null);
  const partitions = new Set(items.map(({ row }) => own(row.cells, keys[0] ?? "")?.text));
  const named = keys.length > 1 && partitions.size === 1 ? keys.slice(1) : keys;
  useEffect(() => {
    list.current?.querySelector(".aa-on")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <nav class={LIST} ref={list} aria-label="Items">
      {items.map((shown, at) => {
        const { key } = shown.row;
        const mark = key === open ? " aa-on" : key && key === comparedWith ? " aa-vs" : "";
        return (
          <button
            key={key || at}
            type="button"
            class={`${LINE}${mark}`}
            aria-current={key === open}
            onClick={() => onOpen(key)}
          >
            <span class={`${CLIPPED} tw:font-mono tw:text-[.8rem] tw:font-semibold`}>
              <Marked text={itemName(shown, named).join(" / ")} words={words} />
            </span>
            <Said shown={shown} keys={keys} />
          </button>
        );
      })}
    </nav>
  );
}

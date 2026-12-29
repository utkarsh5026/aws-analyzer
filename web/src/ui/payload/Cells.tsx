/**
 * A table's cells. A short value is all there. A long text, a nested value or a payload inside a text shows what it is in
 * a line, and a click opens the whole of it under its row (WholeCell), so one huge column never pushes the others away.
 */

import { X } from "lucide-preact";
import { excerptOf } from "../../lib/payload/excerpt";
import { isNumeric } from "../../lib/payload/shape";
import { hasParts, type Payload, type Plain, pathKey } from "../../lib/payload/types";
import { counted, summaryOf } from "../../lib/payload/words";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { Kind } from "./Kind";
import { PlainText } from "./Lines";
import { PayloadLook } from "./PayloadLook";
import { usePickable, useReading } from "./reading";
import { Parts } from "./Tree";
import { Moment, Scalar } from "./Value";

/** Past this, a text gets the table's spare width and opens under its row. */
const LONG_CELL = 60;
/** What's written into a long cell; its width cuts it further. */
const EXCERPT_CHARS = 240;
/** Past this, a cell says how much there is. */
const SAYS_ITS_SIZE = 1_000;
const OPEN_LEVEL = 1;

export const RIGHT = "tw:[&]:text-right";
const CELL = [
  "tw:min-h-4 tw:px-1 tw:-mx-1 tw:py-0 tw:border-0 tw:rounded-sm tw:bg-transparent tw:text-ink",
  "tw:[font:inherit] tw:text-left tw:whitespace-nowrap tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:[&.aa-on]:bg-[var(--line-lit)]",
].join(" ");
const LONG = `${CELL} tw:flex tw:items-baseline tw:gap-3 tw:w-full`;

export function partsWords(value: Plain): string {
  if (!hasParts(value)) return "";
  const size = Object.keys(value).length;
  return Array.isArray(value) ? counted(size, "item") : counted(size, "key");
}

export function isLongText(value: Plain | undefined): value is string {
  return typeof value === "string" && value.length > LONG_CELL;
}

/** Whether there's more to a value than its cell shows. */
export function hasMore(payload: Payload, path: string[], value: Plain | undefined): boolean {
  if (value === undefined) return false;
  if (hasParts(value)) return Object.keys(value).length > 0;
  return isLongText(value) || payload.inner.has(pathKey(path));
}

/** A value in one line: what a payload in it holds, how many parts it has, or its text as far as it fits. */
export function CellLine({ payload, path, value }: { payload: Payload; path: string[]; value: Plain }) {
  const { words } = useReading();
  const inner = payload.inner.get(pathKey(path));
  if (inner)
    return (
      <span class="tw:min-w-0 tw:overflow-hidden tw:text-ellipsis">
        <Kind payload={inner} /> <span class="tw:font-sans tw:text-muted">{summaryOf(inner)}</span>
      </span>
    );
  if (hasParts(value)) return <span class="tw:text-muted">{partsWords(value)}</span>;
  if (!isLongText(value)) return <Scalar value={value} />;
  return (
    <>
      <span class="tw:flex-1 tw:min-w-0 tw:overflow-hidden tw:text-ellipsis">
        <Scalar value={excerptOf(value, EXCERPT_CHARS, words)} />
      </span>
      {value.length > SAYS_ITS_SIZE ? (
        <span class="tw:flex-none tw:font-sans tw:text-[.76rem] tw:text-muted">{humanSize(value.length)}</span>
      ) : null}
    </>
  );
}

interface CellProps {
  payload: Payload;
  path: string[];
  value: Plain | undefined;
  /** Whether its column takes the spare width. */
  isLong: boolean;
  isOpen: boolean;
  onOpen: () => void;
}

export function Cell({ payload, path, value, isLong, isOpen, onOpen }: CellProps) {
  const { isPicked, pick } = usePickable(payload, path, value ?? null);
  if (value === undefined) return <td />;
  const opens = hasMore(payload, path, value);
  const press = () => {
    pick();
    if (opens) onOpen();
  };
  return (
    <td class={isLong ? "tw:[&]:max-w-0" : isNumeric(value) ? RIGHT : ""}>
      <button
        type="button"
        class={`${isLong ? LONG : CELL}${isPicked ? " aa-on" : ""}`}
        aria-expanded={opens ? isOpen : undefined}
        title={opens ? "See all of it" : undefined}
        onClick={press}
      >
        <CellLine payload={payload} path={path} value={value} />
        <Moment value={value} />
      </button>
    </td>
  );
}

interface WholeCellProps {
  payload: Payload;
  path: string[];
  name: string;
  value: Plain;
  onClose: () => void;
}

/** All of one cell: a payload read, a nested value's parts, or a long text a part at a time. */
export function WholeCell({ payload, path, name, value, onClose }: WholeCellProps) {
  const inner = payload.inner.get(pathKey(path));
  const size = typeof value === "string" ? counted(value.length, "character") : partsWords(value);
  return (
    <section
      class="aa-pl-cell tw:sticky tw:left-0 tw:py-2 tw:px-2.5 tw:whitespace-normal"
      aria-label={`${name}, whole`}
    >
      <div class="tw:flex tw:items-center tw:gap-2.5 tw:mb-1.5 tw:font-sans tw:text-[.84rem]">
        <strong class="tw:font-semibold tw:[overflow-wrap:anywhere]">{name}</strong>
        <span class="tw:text-muted">{size}</span>
        <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close the cell" onClick={onClose}>
          <Icon of={X} alone />
        </button>
      </div>
      <div class="tw:max-h-96 tw:overflow-auto">
        {inner ? (
          <PayloadLook payload={inner} level={OPEN_LEVEL} />
        ) : hasParts(value) ? (
          <Parts payload={payload} path={path} value={value} level={OPEN_LEVEL} />
        ) : (
          <PlainText text={String(value)} />
        )}
      </div>
    </section>
  );
}

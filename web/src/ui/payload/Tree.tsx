/**
 * A value as its parts: names and values as a table's ruled lines, without a header to repeat, what's nested under what holds it, and a payload found inside a
 * text opened in its place. Each part is drawn as its shape asks (a table, a picture of numbers), only once it's open,
 * and a map of hundreds of keys a page at a time with a search of its own.
 */

import { ChevronDown, ChevronRight } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { chainOf, isGrid, isManyNumbers, isRows, isShortList } from "../../lib/payload/shape";
import {
  hasParts,
  isBlank,
  isMap,
  own,
  type Payload,
  type Plain,
  type PlainMap,
  pathKey,
} from "../../lib/payload/types";
import { counted, holds } from "../../lib/payload/words";
import { Icon } from "../Icon";
import { partsWords } from "./Cells";
import { SMALL_BOX } from "./ColumnPicker";
import { Kind } from "./Kind";
import { NumberGrid, NumberLine } from "./Numbers";
import { PayloadLook } from "./PayloadLook";
import { MoreButton, RowsTable, useTables } from "./RowsTable";
import { usePickable, useReading } from "./reading";
import { Marked, MORE_BUTTON, Scalar, Value } from "./Value";

const KEYS_AT_ONCE = 25;
const KEYS_SPARE = 5;
const KEYS_MORE = 200;
const OPEN_LEVELS = 3;
const LONG_NAME = 60;
const NAME_SHOWN = 48;
const NAME_FEWEST = 8;
const NAME_MOST = 30;
const PREVIEW_KEYS = 4;
const PREVIEW_CHARS = 70;

const LINE = [
  "tw:flex tw:gap-3 tw:px-1.5 tw:py-0.5 tw:border-b tw:border-line tw:cursor-pointer tw:hover:bg-paper-2 tw:[&.aa-on]:bg-[var(--line-lit)]",
  "tw:font-mono tw:text-[.82rem] tw:leading-[1.75]",
].join(" ");
const NAME = [
  "tw:p-0 tw:border-0 tw:bg-transparent tw:text-ink tw:[font:inherit] tw:font-semibold tw:text-left",
  "tw:cursor-pointer tw:[overflow-wrap:anywhere]",
].join(" ");
const INSIDE = "tw:ml-[13px] tw:pl-3 tw:border-l tw:border-line tw:min-w-0";
const HEAD = "tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:mb-1.5 tw:font-sans tw:text-[.84rem]";

/** What's known about an item's attributes beside their values: their type and part in the key. */
export type Notes = Record<string, string>;

function ShownName({ name }: { name: string }) {
  const { words } = useReading();
  if (name === "") return <span class="tw:font-normal tw:text-muted">(empty name)</span>;
  if (name.length <= LONG_NAME) return <Marked text={name} words={words} />;
  return <span title={`A name of ${counted(name.length, "character")}`}>{`${name.slice(0, NAME_SHOWN)}…`}</span>;
}

function Names({ names, isPlace }: { names: string[]; isPlace: boolean }) {
  if (isPlace) return <span class="tw:font-normal tw:text-muted">{names[0]}</span>;
  return (
    <>
      {names.map((name, at) => (
        <span key={at}>
          {at ? <span class="tw:font-normal tw:text-muted"> › </span> : null}
          <ShownName name={name} />
        </span>
      ))}
    </>
  );
}

interface PartProps {
  payload: Payload;
  path: string[];
  value: Plain;
  level: number;
  /** Whether it's one of a list, named by its place. */
  isPlace: boolean;
  note?: string | undefined;
}

function Note({ note }: { note: string | undefined }) {
  return note ? (
    <span class="tw:ml-auto tw:pl-4 tw:font-sans tw:text-[.76rem] tw:text-muted tw:whitespace-nowrap">{note}</span>
  ) : null;
}

/** A name with its value on the same line. */
function Leaf({ payload, path, value, isPlace, note }: PartProps) {
  const { isPicked, pick } = usePickable(payload, path, value);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the name inside is a button, which keys press
    // biome-ignore lint/a11y/noStaticElementInteractions: the whole line is a larger target for the same button
    <div class={`aa-pl-line ${LINE}${isPicked ? " aa-on" : ""}`} onClick={pick}>
      <button type="button" class={`${NAME} tw:flex-none tw:self-start tw:w-[var(--names)] tw:max-w-[45%]`}>
        <Names names={[path.at(-1) ?? ""]} isPlace={isPlace} />
      </button>
      <span class="tw:min-w-0 tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
        {isShortList(value) ? <ShortList values={value} /> : <LeafValue value={value} />}
      </span>
      <Note note={note} />
    </div>
  );
}

function LeafValue({ value }: { value: Plain }) {
  if (!hasParts(value)) return <Value value={value} />;
  return <span class="tw:text-muted">{Array.isArray(value) ? "empty list" : "empty map"}</span>;
}

function ShortList({ values }: { values: Plain[] }) {
  return (
    <>
      {values.map((value, at) => (
        <span key={at}>
          {at ? <span class="tw:text-muted">, </span> : null}
          <Scalar value={value} />
        </span>
      ))}
    </>
  );
}

interface FoldProps {
  names: string[];
  isPlace: boolean;
  about: ComponentChildren;
  note?: string | undefined;
  isPicked: boolean;
  onPick: () => void;
  /** Whether it's open until someone folds or opens it. */
  startsOpen: boolean;
  children: () => ComponentChildren;
}

/** What holds other values: a line that opens to them, drawn only while it's open. */
function Fold({ names, isPlace, about, note, isPicked, onPick, startsOpen, children }: FoldProps) {
  const { words } = useReading();
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => setChosen(null), [words]);
  const isOpen = chosen ?? startsOpen;
  const press = () => {
    setChosen(!isOpen);
    onPick();
  };
  return (
    <div class="tw:min-w-0">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the name inside is a button, which keys press */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the whole line is a larger target for the same button */}
      <div class={`aa-pl-line ${LINE} tw:[&]:gap-2${isPicked ? " aa-on" : ""}`} onClick={press}>
        <button type="button" class={`${NAME} tw:inline-flex tw:items-baseline tw:gap-1.5`} aria-expanded={isOpen}>
          <span class="tw:self-center tw:text-muted">
            <Icon of={isOpen ? ChevronDown : ChevronRight} size={13} alone />
          </span>
          <span>
            <Names names={names} isPlace={isPlace} />
          </span>
        </button>
        <span class="tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-muted">{about}</span>
        <Note note={note} />
      </div>
      {isOpen ? <div class={INSIDE}>{children()}</div> : null}
    </div>
  );
}

function aboutParts(value: Plain, isPlace: boolean): string {
  if (isManyNumbers(value)) return counted(value.length, "number");
  const words = partsWords(value);
  if (!isPlace || !isMap(value)) return words;
  return `${words}: ${Object.keys(value).slice(0, PREVIEW_KEYS).join(", ").slice(0, PREVIEW_CHARS)}`;
}

/** One named part of a value, as a line, a fold or a payload of its own. */
function Part(props: PartProps) {
  const { payload, path, value, level, isPlace, note } = props;
  const { words, isShort } = useReading();
  const inner = payload.inner.get(pathKey(path));
  const chain = inner ? { names: [path.at(-1) ?? ""], value } : chainOf(path.at(-1) ?? "", value);
  const inside = [...path, ...chain.names.slice(1)];
  const { isPicked, pick } = usePickable(payload, inside, chain.value);
  const isLeaf = !inner && (!hasParts(chain.value) || !Object.keys(chain.value).length || isShortList(chain.value));
  if (isLeaf) return <Leaf {...props} />;
  const isFound = Boolean(words) && holds(chain.names.join(" "), chain.value, words);
  const startsOpen = words ? isFound || Boolean(inner) : isShort || level < OPEN_LEVELS;
  const about = inner ? (
    <span>
      text holding <Kind payload={inner} />
    </span>
  ) : (
    aboutParts(chain.value, isPlace)
  );
  return (
    <Fold
      names={isPlace ? chain.names.slice(0, 1) : chain.names}
      {...{ isPlace, about, note, isPicked, startsOpen }}
      onPick={pick}
    >
      {() =>
        inner ? (
          <PayloadLook payload={inner} level={level + 1} />
        ) : (
          <Parts payload={payload} path={inside} value={chain.value} level={level + 1} />
        )
      }
    </Fold>
  );
}

interface PartsProps {
  payload: Payload;
  path: string[];
  value: Plain;
  level: number;
  notes?: Notes;
}

/** What a value holds, drawn as its shape asks. */
export function Parts({ payload, path, value, level, notes = {} }: PartsProps) {
  const rows = isRows(value) ? value : null;
  const tables = useTables(rows);
  if (isGrid(value)) return <NumberGrid grid={value} />;
  if (isManyNumbers(value)) return <NumberLine numbers={value} />;
  if (tables.length) return <RowsTable payload={payload} path={path} tables={tables} />;
  if (!hasParts(value)) return <Value value={value} />;
  const isShort = Object.keys(value).length <= KEYS_AT_ONCE + KEYS_SPARE;
  const parts = { payload, path, value, level, notes };
  return (
    <>
      {rows ? (
        <p class="tw:m-0 tw:mb-1.5 tw:font-sans tw:text-[.84rem] tw:text-muted">
          <strong class="tw:font-semibold tw:text-ink">{`These ${rows.length} share almost no columns`}</strong>, so a
          table would be blank. Open one to read it.
        </p>
      ) : null}
      {isShort ? <PartList {...parts} entries={Object.entries(value)} /> : <ManyParts {...parts} value={value} />}
    </>
  );
}

/** How wide the names of a list's plain values are, so their values line up. */
function nameWidth(entries: [string, Plain][]): number {
  const plain = entries.filter(([, value]) => !hasParts(value) || isShortList(value));
  const longest = Math.max(NAME_FEWEST, ...plain.map(([name]) => name.length));
  return Math.min(longest, NAME_MOST) + 1;
}

function PartList({ payload, path, value, level, notes = {}, entries }: PartsProps & { entries: [string, Plain][] }) {
  return (
    <div class="aa-pl-tree tw:min-w-0" style={{ "--names": `${nameWidth(entries)}ch` }}>
      {entries.map(([name, each]) => (
        <Part
          key={name}
          payload={payload}
          path={[...path, name]}
          value={each}
          level={level}
          isPlace={Array.isArray(value)}
          note={own(notes, name)}
        />
      ))}
    </div>
  );
}

/** A map or list too long to draw at once: a page of it, the empty ones left out, and a search over all of it. */
function ManyParts(props: PartsProps & { value: Plain[] | PlainMap }) {
  const { words } = useReading();
  const [typed, setTyped] = useState("");
  const [most, setMost] = useState(KEYS_AT_ONCE);
  const [showsEmpty, setShowsEmpty] = useState(false);
  const searched = typed.trim().toLowerCase() || words;
  const all = Object.entries(props.value) as [string, Plain][];
  const filled = all.filter(([, value]) => !isBlank(value));
  const found = searched ? all.filter(([name, value]) => holds(name, value, searched)) : [];
  const entries = found.length || typed.trim() ? found : showsEmpty ? all : filled;
  const empty = all.length - filled.length;
  return (
    <>
      <div class={HEAD}>
        <strong class="tw:font-semibold">{partsWords(props.value)}</strong>
        {empty && !searched ? (
          <button type="button" class={MORE_BUTTON} onClick={() => setShowsEmpty(!showsEmpty)}>
            {`${showsEmpty ? "Hide" : "Show"} the ${empty.toLocaleString("en-US")} empty`}
          </button>
        ) : null}
        <input
          class={`${SMALL_BOX} tw:ml-auto`}
          aria-label="Find a name or value"
          placeholder="Find a name or value"
          value={typed}
          onInput={(event) => {
            setTyped(event.currentTarget.value);
            setMost(KEYS_AT_ONCE);
          }}
        />
      </div>
      {entries.length ? (
        <PartList {...props} entries={entries.slice(0, most)} />
      ) : (
        <p class="tw:m-0 tw:font-sans tw:text-[.84rem] tw:text-muted">Nothing here has that.</p>
      )}
      <MoreButton left={entries.length - most} onMore={() => setMost(most + KEYS_MORE)} />
    </>
  );
}

/**
 * A JSON value to fold and unfold: each object and array a <details>, the first levels open, long ones cut to their
 * first items with a count of the rest. Paths can be marked (a request's settings, with why in a tooltip) or carry a
 * note after their value. Every key and value is text (JSX escapes it): it's AWS data, or a model's.
 */

import { pathKey } from "./bedrockParts";

const OPEN_LEVELS = 2;
const MOST_ITEMS = 200;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** What a tree marks and notes, by path (pathKey). */
export interface TreeMarks {
  marks: Map<string, string>;
  notes: Map<string, string>;
}

const NO_MARKS: TreeMarks = { marks: new Map(), notes: new Map() };

function Scalar({ value }: { value: Json }) {
  if (value === null) return <span class="aa-js-null">null</span>;
  if (typeof value === "string") return <span class="aa-js-string">{JSON.stringify(value)}</span>;
  if (typeof value === "number") return <span class="aa-js-number">{String(value)}</span>;
  return <span class="aa-js-bool">{String(value)}</span>;
}

function entriesOf(value: Json[] | { [key: string]: Json }): [string, Json][] {
  return Array.isArray(value) ? value.map((item, index) => [String(index), item]) : Object.entries(value);
}

function summary(value: Json[] | { [key: string]: Json }): string {
  const count = Array.isArray(value) ? value.length : Object.keys(value).length;
  const noun = Array.isArray(value) ? "item" : "key";
  return `${Array.isArray(value) ? "[" : "{"} ${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"} ${Array.isArray(value) ? "]" : "}"}`;
}

interface NodeProps {
  name: string;
  value: Json;
  path: string[];
  openLevels: number;
  marked: TreeMarks;
}

function Label({ name, path, marked }: { name: string; path: string[]; marked: TreeMarks }) {
  if (!name) return null;
  const why = marked.marks.get(pathKey(path));
  return (
    <span class={why ? "aa-js-key aa-js-marked" : "aa-js-key"} title={why}>
      {`${name}: `}
    </span>
  );
}

function Note({ path, marked }: { path: string[]; marked: TreeMarks }) {
  const note = marked.notes.get(pathKey(path));
  return note ? <span class="aa-js-note">{` ${note}`}</span> : null;
}

function Node({ name, value, path, openLevels, marked }: NodeProps) {
  if (value === null || typeof value !== "object") {
    return (
      <div class="aa-js-line">
        <Label name={name} path={path} marked={marked} />
        <Scalar value={value} />
        <Note path={path} marked={marked} />
      </div>
    );
  }
  const items = entriesOf(value);
  const shown = items.slice(0, MOST_ITEMS);
  return (
    <details class="aa-js-node" open={path.length < openLevels}>
      <summary>
        <Label name={name} path={path} marked={marked} />
        <span class="aa-js-count">{summary(value)}</span>
        <Note path={path} marked={marked} />
      </summary>
      <div class="aa-js-children">
        {shown.map(([key, item]) => (
          <Node key={key} name={key} value={item} path={[...path, key]} openLevels={openLevels} marked={marked} />
        ))}
        {items.length > shown.length ? (
          <div class="aa-js-line aa-quiet">{`… ${(items.length - shown.length).toLocaleString("en-US")} more`}</div>
        ) : null}
      </div>
    </details>
  );
}

interface TreeProps {
  value: unknown;
  /** How many levels start open. */
  openLevels?: number;
  marked?: TreeMarks;
}

/** A parsed JSON value as a tree. */
export function JsonTree({ value, openLevels = OPEN_LEVELS, marked = NO_MARKS }: TreeProps) {
  return (
    <div class="aa-js">
      <Node name="" value={value as Json} path={[]} openLevels={openLevels} marked={marked} />
    </div>
  );
}

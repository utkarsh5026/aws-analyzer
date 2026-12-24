/**
 * A JSON value to fold and unfold: each object and array a <details>, the first levels open, long ones cut to their
 * first items with a count of the rest. Paths can be marked (a request's settings, with why in a tooltip) or carry a
 * note after their value. Every key and value is text (JSX escapes it): it's AWS data, or a model's.
 */

import { QUIET } from "../ui/look";
import { pathKey } from "./bedrockParts";

const JS_KEY = [
  "aa-js-key tw:[.aa-js-line_>_&]:flex-none tw:[.aa-js-line_>_&]:max-w-[45%] tw:text-ink",
  "tw:font-semibold",
].join(" ");
const JS_LINE = [
  "aa-js-line tw:flex tw:pl-[1em] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[&_>_:not(.aa-js-key)]:min-w-0",
].join(" ");
const JS_CHILDREN = [
  "aa-js-children tw:pl-[1.1em] tw:border-l tw:[border-left-style:dotted] tw:border-l-line-2",
  "tw:ml-[.35em]",
].join(" ");
const JS = [
  "aa-js tw:[.aa-pv-full_&]:max-h-none tw:max-h-[var(--aa-pv-tall,62vh)] tw:overflow-auto tw:py-2 tw:px-2.5 tw:border",
  "tw:border-line tw:rounded-[9px] tw:bg-surface tw:[font:.8rem/1.55_var(--mono)]",
  "tw:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_summary]:cursor-pointer tw:[&_summary]:list-none",
  "tw:[&_summary::-webkit-details-marker]:hidden tw:[&_summary::before]:[content:var(--char-25b8)]",
  "tw:[&_summary::before]:inline-block tw:[&_summary::before]:w-[1em] tw:[&_summary::before]:text-muted",
  "tw:[&_details[open]_>_summary::before]:[content:var(--char-25be)]",
].join(" ");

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
  if (value === null) return <span class="aa-js-null tw:[color:var(--ft-image)]">null</span>;
  if (typeof value === "string")
    return <span class="aa-js-string tw:[color:var(--ft-table)]">{JSON.stringify(value)}</span>;
  if (typeof value === "number") return <span class="aa-js-number tw:[color:var(--ft-model)]">{String(value)}</span>;
  return <span class="aa-js-bool tw:[color:var(--ft-image)]">{String(value)}</span>;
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
    <span
      class={why ? `${JS_KEY} aa-js-marked tw:bg-accent-soft tw:rounded-[3px] tw:[cursor:help]` : JS_KEY}
      title={why}
    >
      {`${name}: `}
    </span>
  );
}

function Note({ path, marked }: { path: string[]; marked: TreeMarks }) {
  const note = marked.notes.get(pathKey(path));
  return note ? <span class="aa-js-note tw:text-muted tw:italic">{` ${note}`}</span> : null;
}

function Node({ name, value, path, openLevels, marked }: NodeProps) {
  if (value === null || typeof value !== "object") {
    return (
      <div class={JS_LINE}>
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
        <span class="aa-js-count tw:text-muted">{summary(value)}</span>
        <Note path={path} marked={marked} />
      </summary>
      <div class={JS_CHILDREN}>
        {shown.map(([key, item]) => (
          <Node key={key} name={key} value={item} path={[...path, key]} openLevels={openLevels} marked={marked} />
        ))}
        {items.length > shown.length ? (
          <div class={`${JS_LINE} ${QUIET}`}>{`… ${(items.length - shown.length).toLocaleString("en-US")} more`}</div>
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
    <div class={JS}>
      <Node name="" value={value as Json} path={[]} openLevels={openLevels} marked={marked} />
    </div>
  );
}

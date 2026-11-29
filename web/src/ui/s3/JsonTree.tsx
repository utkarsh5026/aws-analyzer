/**
 * A JSON value to fold and unfold: each object and array a <details>, the first levels open, long ones cut to their
 * first items with a count of the rest. Every key and value is text (JSX escapes it): a file's JSON is AWS data.
 */

const OPEN_LEVELS = 2;
const MOST_ITEMS = 200;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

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

function Node({ name, value, level }: { name: string; value: Json; level: number }) {
  const label = name ? <span class="aa-js-key">{name}: </span> : null;
  if (value === null || typeof value !== "object") {
    return (
      <div class="aa-js-line">
        {label}
        <Scalar value={value} />
      </div>
    );
  }
  const items = entriesOf(value);
  const shown = items.slice(0, MOST_ITEMS);
  return (
    <details class="aa-js-node" open={level < OPEN_LEVELS}>
      <summary>
        {label}
        <span class="aa-js-count">{summary(value)}</span>
      </summary>
      <div class="aa-js-children">
        {shown.map(([key, item]) => (
          <Node key={key} name={key} value={item} level={level + 1} />
        ))}
        {items.length > shown.length ? (
          <div class="aa-js-line aa-quiet">{`… ${(items.length - shown.length).toLocaleString("en-US")} more`}</div>
        ) : null}
      </div>
    </details>
  );
}

/** A parsed JSON value as a tree. */
export function JsonTree({ value }: { value: unknown }) {
  return (
    <div class="aa-js">
      <Node name="" value={value as Json} level={0} />
    </div>
  );
}

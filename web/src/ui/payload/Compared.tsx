/**
 * Two items' payloads value by value: what changed, then what only one of them has. The rest is counted.
 */

import { useMemo, useState } from "preact/hooks";
import { type ComparedValue, compare } from "../../lib/payload/compare";
import type { Payload } from "../../lib/payload/types";
import { counted } from "../../lib/payload/words";
import { MoreButton } from "./RowsTable";
import { Value } from "./Value";

const ROWS_AT_ONCE = 100;
const ROWS_MORE = 200;
const TABLE = [
  "tw:w-full tw:border-collapse tw:font-mono tw:text-[.8rem] tw:[&_:is(th,td)]:py-1 tw:[&_:is(th,td)]:pr-4",
  "tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:align-top tw:[&_:is(th,td)]:border-b",
  "tw:[&_:is(th,td)]:border-b-line tw:[&_td]:w-1/3 tw:[&_td]:[overflow-wrap:anywhere]",
  "tw:[&_th]:font-sans tw:[&_th]:font-semibold tw:[&_th]:text-[.78rem] tw:[&_th]:text-muted",
].join(" ");

function Side({ text }: { text: string | null }) {
  return <td>{text === null ? <span class="tw:font-sans tw:text-muted">not there</span> : <Value value={text} />}</td>;
}

function Rows({ rows }: { rows: ComparedValue[] }) {
  return (
    <>
      {rows.map((row) => (
        <tr key={`${row.name}-${row.one === null}`}>
          <td>{row.name}</td>
          <Side text={row.one} />
          <Side text={row.other} />
        </tr>
      ))}
    </>
  );
}

interface ComparedProps {
  one: { name: string; payload: Payload };
  other: { name: string; payload: Payload };
}

export function Compared({ one, other }: ComparedProps) {
  const { changed, onlyInOne, same } = useMemo(() => compare(one.payload, other.payload), [one.payload, other.payload]);
  const [most, setMost] = useState(ROWS_AT_ONCE);
  const says = changed.length ? `${counted(changed.length, "value")} changed` : "No shared value changed";
  const left = Math.max(changed.length, onlyInOne.length) - most;
  return (
    <div class="aa-pl-compared">
      <p class="tw:m-0 tw:mb-3 tw:text-[.88rem]">
        <strong class="tw:font-semibold">{`${says}, ${same.toLocaleString("en-US")} the same.`}</strong>
        {onlyInOne.length ? ` ${counted(onlyInOne.length, "value")} only in one of them.` : ""}
      </p>
      <table class={TABLE}>
        <thead>
          <tr>
            <th scope="col">value</th>
            <th scope="col">{one.name}</th>
            <th scope="col">{other.name}</th>
          </tr>
        </thead>
        <tbody>
          <Rows rows={changed.slice(0, most)} />
          {onlyInOne.length ? (
            <tr>
              <td colSpan={3} class="tw:pt-3 tw:font-sans tw:text-muted">
                Only in one
              </td>
            </tr>
          ) : null}
          <Rows rows={onlyInOne.slice(0, most)} />
        </tbody>
      </table>
      <MoreButton left={left} onMore={() => setMost(most + ROWS_MORE)} />
    </div>
  );
}

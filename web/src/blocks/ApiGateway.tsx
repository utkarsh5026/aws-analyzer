/**
 * The API Gateway block's component, drawn from the JSON the server sends (apiGatewayTypes.ts), with no HTML from it:
 * where a call's time went, a bar per part on one axis as long as the call, in the order they happened.
 */

import { B_H } from "../ui/look";
import { Prose } from "./actions";
import type { TimeSplitBlock } from "./apiGatewayTypes";
import { type TimeSplitRow, timeSplitRows } from "./timeSplit";

const NUMBER = "tw:text-right tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]";
const GRID = "tw:grid tw:grid-cols-[9.5rem_minmax(0,1fr)_4.5rem_3.5rem] tw:items-center tw:gap-x-3";
const TRACK = "tw:relative tw:h-3.5 tw:rounded tw:bg-paper-2";
const SMALL = "tw:text-muted tw:text-[.78rem]";

/** A part's bar is never thinner than this, and one at the very end stays inside the track. */
const THINNEST = "3px";

function Row({ row }: { row: TimeSplitRow }) {
  const isBad = row.tone === "bad";
  const left = `min(${row.left}%, calc(100% - ${THINNEST}))`;
  return (
    <li class={`aa-split-row tw:py-1.5 ${GRID}`}>
      <span>{row.name}</span>
      <span class={TRACK} aria-hidden="true">
        <i
          class={`tw:absolute tw:inset-y-0 tw:rounded ${isBad ? "tw:bg-bad" : "tw:bg-accent"}`}
          style={{ left, width: `max(${THINNEST}, ${row.width}%)` }}
        />
      </span>
      <span class={`${NUMBER} ${isBad ? "tw:text-bad tw:font-semibold" : ""}`}>{row.text}</span>
      <span class={`${NUMBER} tw:text-muted`}>{row.share}</span>
    </li>
  );
}

/** Where a call's time went: the authorizer, the backend and API Gateway itself, the one to blame in red. */
export function TimeSplitView({ block }: { block: TimeSplitBlock }) {
  const rows = timeSplitRows(block);
  if (!rows.length) return null;
  return (
    <section class="aa-split tw:text-[.88rem]">
      {block.title ? <h3 class={B_H}>{block.title}</h3> : null}
      <ol class="tw:list-none tw:m-0 tw:p-0">
        {rows.map((row) => (
          <Row key={row.name} row={row} />
        ))}
      </ol>
      <div class={`${GRID} ${SMALL}`} aria-hidden="true">
        <span />
        <span class="tw:flex tw:justify-between">
          <span>the call arrives</span>
          <span>{`answered after ${block.total_text}`}</span>
        </span>
      </div>
      {block.notes.map((note, index) => (
        <p key={index} class="tw:mt-3 tw:mb-0 tw:text-muted">
          <Prose parts={note} />
        </p>
      ))}
    </section>
  );
}

/**
 * The parts of a table's page that read many items once asked: how far to go (Reaches), how far a read has got with its
 * Stop (ReadProgress), and what it went through.
 */

import { Square } from "lucide-preact";
import type { PageTable } from "../../api/dynamodb";
import { foundWords, type Reach, reachesFor, wholeReadWords } from "../../lib/tableReads";
import { Icon } from "../Icon";
import { GHOST, SPIN } from "../look";
import type { TableRead } from "./useTableRead";

const SMALL = "tw:m-0 tw:text-muted tw:text-[.78rem] tw:leading-[1.5]";

/** A read under way: the items so far, and Stop, which keeps what it found. */
export function ReadProgress({ read }: { read: TableRead }) {
  if (!read.isReading) return null;
  return (
    <p class="aa-ddb-reading tw:flex tw:items-center tw:gap-2 tw:m-0 tw:text-[.84rem]" role="status">
      <span class={SPIN} aria-hidden="true" />
      <span class="tw:[font-variant-numeric:tabular-nums]">{`${read.read.toLocaleString("en-US")} items read`}</span>
      <button
        type="button"
        class={`${GHOST} tw:inline-flex tw:items-center tw:gap-1.5`}
        disabled={read.isStopping}
        title="Stop reading and keep what it found so far"
        onClick={read.stop}
      >
        <Icon of={Square} size={12} />
        {read.isStopping ? "Stopping…" : "Stop"}
      </button>
    </p>
  );
}

/** Why a read couldn't, or what it went through. */
export function ReadOutcome({ read }: { read: TableRead }) {
  if (read.error)
    return (
      <p class="tw:m-0 tw:text-bad tw:text-[.84rem]" role="alert">
        {read.error}
      </p>
    );
  return read.found ? <p class={`${SMALL} aa-ddb-went`}>{foundWords(read.found)}</p> : null;
}

interface ReachesProps {
  table: PageTable;
  read: TableRead;
  onPick: (reach: Reach) => void;
}

/** How many items to go through, a button each, and what every item would take. */
export function Reaches({ table, read, onPick }: ReachesProps) {
  if (read.isReading) return <ReadProgress read={read} />;
  return (
    <>
      <div class="aa-ddb-reaches tw:flex tw:flex-wrap tw:gap-1.5">
        {reachesFor(table.items).map((reach) => (
          <button key={reach.label} type="button" class={GHOST} onClick={() => onPick(reach)}>
            {reach.label}
          </button>
        ))}
      </div>
      <p class={SMALL}>{`Every item: ${wholeReadWords(table, table.items, table.size_bytes)}.`}</p>
    </>
  );
}

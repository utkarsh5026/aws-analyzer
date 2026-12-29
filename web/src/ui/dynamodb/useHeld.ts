/**
 * What the rows of a list hold, read once per row and kept with it, a row at a time so a page of big payloads never holds
 * up a click; null for a row not read yet.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import type { ItemRow } from "../../api/dynamodb";
import { type HeldItem, holdings } from "../../lib/heldItems";

const known = new WeakMap<ItemRow, HeldItem>();
const TURN_MS = 16;

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function useHeld(rows: ItemRow[]): (HeldItem | null)[] {
  const [reads, countReads] = useState(0);
  const first = rows[0];
  const total = rows.length;
  useEffect(() => {
    let isCurrent = true;
    const readAll = async () => {
      let since = performance.now();
      for (const row of rows) {
        if (!isCurrent) return;
        if (known.has(row)) continue;
        known.set(row, await holdings(row));
        if (performance.now() - since < TURN_MS) continue;
        await nextTurn();
        since = performance.now();
      }
      if (isCurrent) countReads((before) => before + 1);
    };
    readAll();
    return () => {
      isCurrent = false;
    };
  }, [first, total]);
  return useMemo(() => rows.map((row) => known.get(row) ?? null), [rows, reads]);
}

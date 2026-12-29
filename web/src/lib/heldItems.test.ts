import { describe, expect, it } from "vitest";
import type { ItemRow, OneItem } from "../api/dynamodb";
import { counterpart, holdings, itemColumns, readItem } from "./heldItems";
import type { Plain } from "./payload/types";

function rowOf(cells: Record<string, string>, whole: Record<string, Plain> = {}): ItemRow {
  const shown = Object.fromEntries(Object.entries(cells).map(([name, text]) => [name, { text, type: "S" }]));
  return { key: cells.pk ?? "", size: 10, cells: shown, whole, left_out: [] };
}

describe("what a row holds", () => {
  it("puts a format found in text before the table's own lists, and is searched inside", async () => {
    const held = await holdings(rowOf({ pk: "A" }, { lines: [{ sku: "S" }], event: '{"city": "Pune"}' }));
    expect(held.payloads.map(({ name }) => name)).toEqual(["event", "lines"]);
    expect(held.searched).toContain("pune");
  });
});

describe("the columns of a list of items", () => {
  it("shows what most items have, and leaves the rare ones and payloads out", async () => {
    const rows = Array.from({ length: 10 }, (_, at) =>
      rowOf({ pk: `${at}`, status: `${at % 3}`, ...(at === 0 ? { email: "a@b.c" } : {}) }),
    );
    const held = await Promise.all(rows.map(holdings));
    const columns = itemColumns(rows, ["pk", "status", "email"], ["pk"], held);
    expect(columns.shown).toEqual(["status"]);
    expect(columns.kinds.all).toEqual(["status", "email"]);
  });

  it("doesn't take JavaScript's own names for a row's", () => {
    const rows = [rowOf({ pk: "1", constructor: "c" }), rowOf({ pk: "2" })];
    expect(itemColumns(rows, ["pk", "constructor"], ["pk"], []).shown).toEqual(["constructor"]);
  });
});

it("reads an open item's payloads apart from its plain attributes", async () => {
  const field = (name: string, value: Plain, role = "") => ({ name, type: "string", role, value, special: [] });
  const item = {
    size: 1,
    fields: [field("pk", "A", "partition key"), field("status", "paid"), field("event", '{"id": 7}')],
    paths: [],
    json: "",
    call: "",
    snippets: [],
  } as OneItem;
  const read = await readItem(item);
  expect(read.payloads.map(({ name }) => name)).toEqual(["event"]);
  expect(read.facts.map(({ name }) => name)).toEqual(["status"]);
  expect(read.whole.inner.get("event")?.kind).toBe("json");
  expect(counterpart("event", read.payloads)?.name).toBe("event");
  expect(counterpart("answer", read.payloads)?.name).toBe("event");
});

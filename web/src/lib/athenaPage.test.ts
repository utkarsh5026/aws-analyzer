import { describe, expect, it } from "vitest";
import type { AthenaPage, ListedQuery, ListedTable } from "../api/athena";
import {
  athenaAddress,
  athenaLabelFor,
  athenaPageForAction,
  athenaWindow,
  chipCounts,
  filterQueries,
  filterTables,
  isRecent,
  pickedCause,
  pickedKind,
  placeInDays,
  queryFilterOf,
  valuesOf,
  verdictLinks,
  windowOptions,
} from "./athenaPage";
import { openRoute, pageForCall } from "./pages";

const NOW = new Date("2026-12-23T12:00:00Z");

function query(id: string, extra: Partial<ListedQuery> = {}): ListedQuery {
  return {
    id,
    sql: "SELECT * FROM sales.orders",
    state: "SUCCEEDED",
    workgroup: "primary",
    database: "sales",
    submitted: "2026-12-22T10:00:00Z",
    seconds: 3,
    scanned: 1024,
    cost: 0,
    tables: ["sales.orders"],
    reused: false,
    kind: 0,
    failure: "",
    error: "",
    ...extra,
  };
}

const QUERIES = [
  query("one"),
  query("two", { state: "FAILED", failure: "table", error: "TABLE_NOT_FOUND", workgroup: "etl", kind: 1 }),
  query("three", { cost: 1.2 }),
  query("four", { cost: 4 }),
];

describe("where an Athena call opens", () => {
  it.each([
    [{ command: "failures" }, "#/athena/failures"],
    [{ command: "query", args: ["abc-1"] }, "#/athena/queries?query=abc-1"],
    [{ command: "queries", kwargs: { status: "failed", match: "orders" } }, "#/athena/queries?status=failed&q=orders"],
    [{ command: "table_info", args: ["sales.orders"] }, "#/athena/@glue_table/sales.orders"],
    [{ command: "catalog", args: ["sales"] }, "#/athena/tables?database=sales"],
    [{ command: "query_code", args: ["SELECT 1"] }, "#/athena/price?sql=SELECT+1"],
  ])("sends %o to its place", (action, route) => {
    expect(athenaPageForAction({ call: "", ...action })).toBe(route);
  });

  it("keeps the page's window unless the call names one", () => {
    const window = { since: "30d", until: "" };
    expect(athenaPageForAction({ call: "", command: "failures" }, window)).toBe("#/athena/failures?since=30d");
    expect(athenaPageForAction({ call: "", command: "failures", kwargs: { since: "1h" } }, window)).toBe(
      "#/athena/failures?since=1h",
    );
  });

  it("has no place for a command line", () => {
    expect(athenaPageForAction({ call: "aws glue start-crawler", cli: true })).toBeNull();
  });

  it("is what a search result, an old address and a report's call open", () => {
    expect(openRoute("athena", "table_info", { table: "sales.orders" })).toBe("#/athena/@glue_table/sales.orders");
    expect(openRoute("athena", "explore", {})).toBe("#/athena/overview");
    expect(pageForCall("athena", { call: "", command: "crawlers" })).toBe("#/athena/crawlers");
  });

  it("says where the link goes", () => {
    expect(athenaLabelFor({ call: "", command: "table_info", args: ["sales.orders"] })).toBe("Open sales.orders");
    expect(athenaLabelFor({ call: "", command: "expensive" })).toBe("Open Costs");
  });
});

describe("the window in the address", () => {
  it("says nothing for the last 7 days", () => {
    expect(windowOptions(athenaWindow({}, NOW))).toEqual({});
    expect(windowOptions(athenaWindow({ since: "30d" }, NOW))).toEqual({ since: "30d", until: "" });
  });

  it("reads whole days as moments", () => {
    const window = athenaWindow({ since: "2026-12-01", until: "2026-12-03" }, NOW);
    expect(athenaAddress("overview", window, NOW)).toBe(
      "api/athena/overview?since=2026-12-01T00%3A00%3A00Z&until=2026-12-04T00%3A00%3A00Z",
    );
  });
});

describe("the queries kept", () => {
  const ids = (args: Record<string, string>) => filterQueries(QUERIES, queryFilterOf(args)).map((each) => each.id);

  it("by a chip, a workgroup, a kind and words", () => {
    expect(ids({})).toEqual(["one", "two", "three", "four"]);
    expect(ids({ status: "FAILED" })).toEqual(["two"]);
    expect(ids({ workgroup: "etl" })).toEqual(["two"]);
    expect(ids({ kind: "1" })).toEqual(["two"]);
    expect(ids({ q: "orders not_found" })).toEqual(["two"]);
  });

  it("puts the dearest first among the costliest", () => {
    expect(ids({ status: "costly" })).toEqual(["four", "three"]);
  });

  it("counts what each chip keeps, and a menu's values", () => {
    expect(chipCounts(QUERIES)).toMatchObject({ "": 4, failed: 1, costly: 2, running: 0 });
    expect(valuesOf(["a", "b", "b", ""])).toEqual([
      { value: "b", count: 2 },
      { value: "a", count: 1 },
    ]);
  });
});

describe("the tables kept", () => {
  const table = (name: string, extra: Partial<ListedTable> = {}) =>
    ({
      name,
      database: "sales",
      format: "Parquet",
      keys: ["dt"],
      location: "",
      status: "",
      tone: "ok",
      queries: 1,
      ...extra,
    }) as ListedTable;
  const TABLES = [
    table("sales.orders"),
    table("sales.clicks", { tone: "bad", queries: 0 }),
    table("hr.x", { database: "hr" }),
  ];

  it("by a chip, a database and words", () => {
    const names = (...asked: [string, string, string]) => filterTables(TABLES, ...asked).map((each) => each.name);
    expect(names("bad", "", "")).toEqual(["sales.clicks"]);
    expect(names("", "hr", "")).toEqual(["hr.x"]);
    expect(names("", "", "parquet orders")).toEqual(["sales.orders"]);
  });
});

describe("the page's small sums", () => {
  it("places a moment among the days drawn", () => {
    const days = [{ day: "2026-12-22" }, { day: "2026-12-23" }];
    expect(placeInDays(days, "2026-12-22T12:00:00Z")).toBe(0.25);
    expect(placeInDays([], "2026-12-22T12:00:00Z")).toBe(0);
  });

  it("knows a failure of the last day", () => {
    expect(isRecent("2026-12-22T13:00:00Z", NOW.toISOString())).toBe(true);
    expect(isRecent("2026-12-20T13:00:00Z", NOW.toISOString())).toBe(false);
  });

  it("falls back to the first kind and cause", () => {
    expect(pickedKind([], "3")).toBe(0);
    expect(pickedCause([], "x")).toBeUndefined();
  });

  it("offers the verdict's tab first, then what costs most", () => {
    const page = { verdict: { tab: "failures" }, totals: { cost: 3 } } as AthenaPage;
    expect(verdictLinks(page, {}).map((link) => [link.href, link.isPrimary])).toEqual([
      ["#/athena/failures", true],
      ["#/athena/costs", false],
    ]);
  });
});

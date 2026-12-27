import { describe, expect, it } from "vitest";
import type { AccessPath, TableUsage } from "../api/dynamodb";
import { openRoute, pageForCall, pageForCommand } from "./pages";
import { parseRoute } from "./route";
import {
  capacityUsed,
  expiryWords,
  itemAddress,
  itemsAddress,
  itemsQueryOf,
  itemsRoute,
  NO_QUERY,
  pathUseWords,
  pathWords,
  readWords,
  tablePage,
  tablePageForAction,
  tableTabOf,
  unitsWords,
} from "./tablePage";

const call = (command: string, args: unknown[], kwargs: Record<string, unknown> = {}) => ({
  call: `${command}(...)`,
  command,
  args,
  kwargs,
});

const NOW = Date.UTC(2026, 11, 22);
const NOW_SECONDS = NOW / 1000;

describe("a table's page", () => {
  it("has its address, the Overview without a tab", () => {
    expect(tablePage("orders")).toBe("#/dynamodb/@table/orders");
    expect(tablePage("orders", "items")).toBe("#/dynamodb/@table/orders?tab=items");
    expect(tableTabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("is where table_info opens, from a link or a report's call", () => {
    expect(openRoute("dynamodb", "table_info", { table: "orders" })).toBe("#/dynamodb/@table/orders");
    expect(pageForCall("dynamodb", call("table_info", ["orders"], { hours: 48 }))).toBe("#/dynamodb/@table/orders");
    expect(pageForCall("dynamodb", call("tables", []))).toBe("#/dynamodb/tables");
    expect(pageForCall("s3", call("table_info", ["orders"]))).toBeNull();
  });
});

describe("what the Items tab asks for", () => {
  const query = {
    index: "by-status",
    partition: "failed",
    op: "begins_with",
    sort: "2026-0",
    isDescending: true,
    isSpread: false,
    filters: [{ attribute: "total", op: ">", value: "300" }],
  };

  it("comes back from its address as it went", () => {
    const { args } = parseRoute(itemsRoute("orders", query, '{"pk":{"S":"A"}}'));
    expect(itemsQueryOf(args)).toEqual(query);
    expect(args.item).toBe('{"pk":{"S":"A"}}');
  });

  it("leaves a sort key out without a partition key, which can't use one", () => {
    const { args } = parseRoute(itemsRoute("orders", { ...query, partition: "" }));
    expect(args).toEqual({ tab: "items", index: "by-status", where: '[["total",">","300"]]' });
  });

  it("reads a broken address as asking for everything", () => {
    expect(itemsQueryOf({ where: "nonsense", op: "drop" })).toEqual(NO_QUERY);
    expect(itemsQueryOf({ where: "42" })).toEqual(NO_QUERY);
  });

  it("is sent to the server, with where the last page ended", () => {
    expect(itemsAddress("orders", NO_QUERY)).toBe("api/dynamodb/items/orders");
    const sent = new URLSearchParams(itemsAddress("orders", query, "K").split("?")[1]);
    expect(Object.fromEntries(sent)).toEqual({
      index: "by-status",
      partition: "failed",
      op: "begins_with",
      sort: "2026-0",
      descending: "true",
      where: '[["total",">","300"]]',
      start: "K",
    });
    expect(itemAddress("a b", "{}")).toBe("api/dynamodb/item/a%20b?key=%7B%7D");
  });
});

describe("where a call goes on the page", () => {
  const asked = (route: string | null) => itemsQueryOf(parseRoute(route ?? "").args);

  it("asks for the same items", () => {
    expect(asked(tablePageForAction(call("query", ["orders", "USER#1", ["begins_with", "ORDER#"]])))).toMatchObject({
      partition: "USER#1",
      op: "begins_with",
      sort: "ORDER#",
    });
    expect(asked(tablePageForAction(call("get", ["orders", "USER#1", "ORDER#1"])))).toMatchObject({
      partition: "USER#1",
      op: "=",
      sort: "ORDER#1",
    });
    const scanned = tablePageForAction(
      call("scan", ["orders"], { where: { zip: "42", total: [">", 300], x: ["exists"] } }),
    );
    expect(asked(scanned).filters).toEqual([
      { attribute: "zip", op: "=", value: "'42'" },
      { attribute: "total", op: ">", value: "300" },
      { attribute: "x", op: "exists", value: "" },
    ]);
  });

  it("is nowhere for what the page can't say", () => {
    expect(tablePageForAction(call("query", ["orders", "A", ["between", 1, 2]]))).toBeNull();
    expect(tablePageForAction(call("scan", ["orders"], { where: { total: ["between", 1, 2] } }))).toBeNull();
    expect(tablePageForAction(call("value_counts", ["orders", "status"], { where: { total: 1 } }))).toBeNull();
    expect(tablePageForAction(call("sql", ["DELETE"]))).toBeNull();
    expect(tablePageForAction({ call: "aws dynamodb ...", cli: true })).toBeNull();
  });
});

describe("where the commands without a page of their own went", () => {
  const argsOf = (route: string | null) => parseRoute(route ?? "").args;

  it("sample and count to the Items tab, value_counts and largest to Schema, sql to PartiQL", () => {
    expect(argsOf(tablePageForAction(call("sample", ["orders"], { where: { status: "failed" } })))).toEqual({
      tab: "items",
      spread: "1",
      where: '[["status","=","failed"]]',
    });
    expect(argsOf(tablePageForAction(call("count", ["orders"])))).toEqual({ tab: "items" });
    expect(argsOf(tablePageForAction(call("value_counts", ["orders", "address.city"])))).toEqual({
      tab: "schema",
      attr: "address.city",
    });
    expect(tablePageForAction(call("largest", ["orders"]))).toBe("#/dynamodb/@table/orders?tab=schema");
    const sql = tablePageForAction(call("sql", ['SELECT * FROM "orders"."by-status" WHERE status = ?', "42"]));
    expect(sql).toContain("#/dynamodb/@table/orders?tab=partiql");
    expect(argsOf(sql).values).toBe("[\"'42'\"]");
  });

  it("an old report's address to the table's tab, or the list when it names none", () => {
    expect(pageForCommand("dynamodb", "sample", { table: "orders", n: "20" })).toBe(
      "#/dynamodb/@table/orders?tab=items&spread=1",
    );
    expect(pageForCommand("dynamodb", "value_counts", { table: "orders", attribute: "status" })).toBe(
      "#/dynamodb/@table/orders?tab=schema&attr=status",
    );
    expect(argsOf(pageForCommand("dynamodb", "query", { table: "orders", partition: "USER#1" })).pk).toBe("USER#1");
    expect(pageForCommand("dynamodb", "tables", {})).toBe("#/dynamodb/tables");
    expect(pageForCommand("dynamodb", "count", {})).toBe("#/dynamodb/tables");
  });
});

describe("the page's words", () => {
  const path: AccessPath = {
    index: "",
    kind: "table",
    partition_key: "pk",
    partition_type: "string",
    sort_key: "sk",
    sort_type: "string",
    projection: "all attributes",
    items: 1,
    size_bytes: 1,
    capacity: "",
    state: "",
    read_units: null,
    write_units: null,
    throttles: null,
  };

  it("say what each key was used for, when CloudWatch was read", () => {
    expect(pathUseWords(path, { days: 1 })).toBe("");
    expect(pathUseWords({ ...path, read_units: 0, write_units: 0 }, { days: 1 })).toBe("not used in 24 h");
    expect(pathUseWords({ ...path, read_units: 1204, write_units: 80 }, { days: 1 })).toBe(
      "1,204 read and 80 write units in 24 h",
    );
  });

  it("say what each key lets you ask", () => {
    expect(pathWords(path)).toBe("Give a pk to get its items in sk order, or only a range of sk.");
    expect(pathWords({ ...path, sort_key: "" })).toContain("its one item");
    expect(pathWords({ ...path, sort_key: "", index: "by-email" })).toContain("every item that has it");
  });

  it("say when an item expires", () => {
    expect(expiryWords(NOW_SECONDS + 3 * 3600, NOW)).toBe("expires in 3 h");
    expect(expiryWords(NOW_SECONDS - 5 * 86_400, NOW)).toContain("expired 5 days ago");
    expect(expiryWords("soon", NOW)).toContain("never expires");
  });

  it("say what was read", () => {
    expect(readWords(50, 50)).toBe("50 items");
    expect(readWords(1, 5000)).toBe("1 item matches, of 5,000 read");
    expect([0.123, 4.224, 22062.9].map(unitsWords)).toEqual(["0.12", "4.2", "22,063"]);
  });

  it("say how full the capacity got at its busiest, never on-demand", () => {
    const usage = { peak_reads: 40, peak_writes: 30, read_capacity: 100, write_capacity: 50 } as TableUsage;
    expect(capacityUsed(usage)).toBeCloseTo(0.6);
    expect(capacityUsed({ ...usage, read_capacity: null })).toBeNull();
    expect(capacityUsed(null)).toBeNull();
  });
});

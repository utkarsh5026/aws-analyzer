import { describe, expect, it } from "vitest";
import type { AccessPath, TableUsage } from "../api/dynamodb";
import { openRoute, pageForCall } from "./pages";
import { parseRoute } from "./route";
import {
  capacityUsed,
  expiryWords,
  itemAddress,
  itemsAddress,
  itemsQueryOf,
  itemsRoute,
  NO_QUERY,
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
    expect(pageForCall("dynamodb", call("tables", []))).toBeNull();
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
    expect(tablePageForAction(call("value_counts", ["orders", "status"]))).toBeNull();
    expect(tablePageForAction({ call: "aws dynamodb ...", cli: true })).toBeNull();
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
  };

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

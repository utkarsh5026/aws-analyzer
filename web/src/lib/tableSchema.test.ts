import { describe, expect, it } from "vitest";
import type { ItemKind, SchemaAttribute, SchemaPage } from "../api/dynamodb";
import { parseRoute } from "./route";
import { itemsQueryOf, tablePageForAction } from "./tablePage";
import {
  distinctWords,
  hasCommonValues,
  isPatchy,
  kindRoute,
  oddItemLinks,
  sampleSizes,
  sampleWords,
  schemaRoute,
  schemaViewOf,
  shareWords,
  shownAttributes,
  sortCounts,
  valuesWords,
} from "./tableSchema";

const ORDER: ItemKind = {
  label: "ORDER#<number>",
  items: 10,
  size: 1000,
  conditions: [{ attribute: "sk", op: "begins_with", value: "ORDER#" }],
};
const PROFILE: ItemKind = {
  label: "PROFILE",
  items: 2,
  size: 100,
  conditions: [{ attribute: "sk", op: "=", value: "PROFILE" }],
};
const KINDS = [ORDER, PROFILE];

function attribute(path: string, changed: Partial<SchemaAttribute> = {}): SchemaAttribute {
  return {
    path,
    name: path.split(".").at(-1) ?? path,
    depth: path.split(".").length - 1,
    roles: [],
    types: [{ code: "S", name: "string", items: 10 }],
    items: 10,
    by_kind: [10, 0],
    distinct: 10,
    is_distinct_capped: false,
    values: [],
    examples: ["a1"],
    span: "2 chars",
    empty: 0,
    ...changed,
  };
}

const AMOUNT = attribute("amount", {
  types: [
    { code: "N", name: "number", items: 9 },
    { code: "S", name: "string", items: 1 },
  ],
});
const COUPON = attribute("coupon", { items: 4, by_kind: [4, 0] });
const CITY = attribute("address.city", { items: 2, by_kind: [0, 2], empty: 1 });
const PAGE = { kinds: KINDS, attributes: [AMOUNT, COUPON, CITY] } as SchemaPage;

describe("the Schema tab's address", () => {
  it("comes back as it went, the usual sample left out", () => {
    const view = { sample: 5000, kind: "ORDER#<number>", attribute: "address.city" };
    expect(schemaViewOf(parseRoute(schemaRoute("orders", view)).args)).toEqual(view);
    expect(schemaRoute("orders", { sample: 1000, kind: "", attribute: "" })).toBe(
      "#/dynamodb/@table/orders?tab=schema",
    );
    expect(schemaViewOf({ n: "lots" }).sample).toBe(1000);
    expect(schemaViewOf({ n: "50000" }).sample).toBe(1000);
  });

  it("offers a sample size an address asks for beside the usual ones", () => {
    expect(sampleSizes(1000)).toEqual([200, 1000, 5000]);
    expect(sampleSizes(300)).toEqual([200, 300, 1000, 5000]);
  });

  it("is where schema() opens, with its sample", () => {
    const call = (args: unknown[], kwargs = {}) => ({ call: "schema(...)", command: "schema", args, kwargs });
    expect(tablePageForAction(call(["orders", 5000]))).toBe("#/dynamodb/@table/orders?tab=schema&n=5000");
    expect(tablePageForAction(call(["orders"]))).toBe("#/dynamodb/@table/orders?tab=schema");
    expect(tablePageForAction(call(["orders"], { index: "by-status" }))).toBeNull();
  });
});

describe("the attributes listed", () => {
  const paths = (kind: string, text: string, sort: "all" | "mixed" | "patchy" | "empty") =>
    shownAttributes(PAGE, kind, { text, sort }).map((each) => each.path);

  it("are narrowed by kind, name and what's odd about them", () => {
    expect(paths("", "", "all")).toHaveLength(3);
    expect(paths("PROFILE", "", "all")).toEqual(["address.city"]);
    expect(paths("", "CITY", "all")).toEqual(["address.city"]);
    expect(paths("", "", "mixed")).toEqual(["amount"]);
    expect(paths("gone", "", "patchy")).toEqual(["coupon"]);
    expect(sortCounts(PAGE)).toEqual({ all: 3, mixed: 1, patchy: 1, empty: 1 });
  });

  it("aren't patchy only because another kind of item hasn't got them", () => {
    expect(isPatchy(CITY, KINDS)).toBe(false);
    expect(isPatchy(COUPON, KINDS)).toBe(true);
  });
});

describe("links to items", () => {
  const filtersOf = (href: string | null) => itemsQueryOf(parseRoute(href ?? "").args).filters;

  it("find a kind by its keys", () => {
    expect(filtersOf(kindRoute("orders", ORDER))).toEqual(ORDER.conditions);
    expect(kindRoute("orders", { ...ORDER, conditions: [] })).toBeNull();
  });

  it("find the items with an unusual type, and those of a kind without the attribute", () => {
    const [odd] = oddItemLinks("orders", AMOUNT, KINDS);
    expect(odd?.label).toBe("Where it's a string (1)");
    expect(filtersOf(odd?.href ?? "")).toEqual([{ attribute: "amount", op: "type", value: "S" }]);
    const [missing] = oddItemLinks("orders", COUPON, KINDS);
    expect(missing?.label).toBe("ORDER#<number> without it (6)");
    expect(filtersOf(missing?.href ?? "")).toEqual([
      ...ORDER.conditions,
      { attribute: "coupon", op: "not_exists", value: "" },
    ]);
  });

  it("leave out a kind nothing finds", () => {
    expect(oddItemLinks("orders", COUPON, [{ ...ORDER, conditions: [] }, PROFILE])).toEqual([]);
  });
});

describe("the words", () => {
  it("never round a share up to all", () => {
    expect([1, 0.9973, 0.004, 0].map(shareWords)).toEqual(["all", "99%", "<1%", ""]);
  });

  it("say what was read", () => {
    expect(sampleWords({ sampled: 1, items_about: 1, is_whole: true })).toBe("1 item, the whole table");
    expect(sampleWords({ sampled: 1000, items_about: 52310, is_whole: false })).toBe(
      "1,000 of about 52,310 items, spread across the table",
    );
    expect(sampleWords({ sampled: 1000, items_about: 0, is_whole: false })).toBe(
      "1,000 items, spread across the table",
    );
  });

  it("show shares for a few common values, an example for texts and the span for the rest", () => {
    expect(hasCommonValues(attribute("status", { values: [{ text: "paid", items: 6 }] }))).toBe(true);
    expect(hasCommonValues(attribute("pk", { values: [{ text: "USER#1", items: 1 }] }))).toBe(false);
    expect(valuesWords(attribute("id"))).toBe("all different, like a1");
    expect(valuesWords(attribute("payload", { examples: ["xxx…"], span: "337,920 chars" }))).toBe("337,920 chars");
    expect(distinctWords(attribute("note", { distinct: 1 }))).toBe("always the same value");
  });
});

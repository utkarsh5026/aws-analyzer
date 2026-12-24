import { describe, expect, it } from "vitest";
import type { AccessPath } from "../api/dynamodb";
import { boxesFor, placeholders, readingOf, sqlAddress, sqlViewOf, startersFor, whyNotRun } from "./partiql";
import { parseRoute } from "./route";
import { partiqlRoute } from "./tablePage";

const TABLE = { index: "", partition_key: "pk", sort_key: "sk" } as AccessPath;
const BY_STATUS = { index: "by-status", partition_key: "status", sort_key: "" } as AccessPath;
const PATHS = [TABLE, BY_STATUS];

describe("a statement", () => {
  it("comes back from its address as it went", () => {
    const route = partiqlRoute("orders", 'SELECT * FROM "orders" WHERE pk = ?', ["USER#1"], "{}");
    expect(sqlViewOf(parseRoute(route).args)).toEqual({
      statement: 'SELECT * FROM "orders" WHERE pk = ?',
      values: ["USER#1"],
      item: "{}",
    });
    expect(sqlViewOf({ sql: "SELECT 1", values: "nonsense" }).values).toEqual([]);
  });

  it("needs a value for each ? outside its quotes", () => {
    expect(placeholders("SELECT * FROM \"a?\" WHERE x = ? AND y = 'why?' AND z = ?")).toBe(2);
    expect(boxesFor("WHERE a = ? AND b = ?", ["1"])).toEqual(["1", ""]);
    expect(whyNotRun("SELECT * FROM t WHERE a = ?", [])).toBe("Fill in value 1.");
    expect(whyNotRun("select * from t", [])).toBe("");
  });

  it("only runs when it's a SELECT", () => {
    expect(whyNotRun("DELETE FROM t WHERE a = 1", [])).toContain("Only a SELECT");
    expect(whyNotRun(" ", [])).toContain("Write");
  });

  it("goes to the server with its values and where the last page ended", () => {
    const sent = new URLSearchParams(sqlAddress("orders", "SELECT 1", ["a"], "K").split("?")[1]);
    expect(Object.fromEntries(sent)).toEqual({ statement: "SELECT 1", values: '["a"]', start: "K" });
  });
});

describe("how a statement reads", () => {
  const isByKey = (statement: string) => readingOf(statement, PATHS)?.isByKey;

  it("is by key when it asks for the partition key of what it reads", () => {
    expect(isByKey('SELECT * FROM "orders" WHERE pk = ?')).toBe(true);
    expect(isByKey("SELECT * FROM \"orders\" WHERE \"pk\" IN ['a', 'b'] AND total > 3")).toBe(true);
    expect(isByKey('SELECT * FROM "orders"."by-status" WHERE status = ?')).toBe(true);
  });

  it("goes through everything otherwise, saying so", () => {
    expect(isByKey('SELECT * FROM "orders"')).toBe(false);
    expect(isByKey('SELECT * FROM "orders" WHERE status = ?')).toBe(false);
    expect(isByKey('SELECT * FROM "orders" WHERE a.pk = 1')).toBe(false);
    expect(isByKey("SELECT * FROM \"orders\" WHERE note = 'pk = 1'")).toBe(false);
    expect(isByKey('SELECT * FROM "orders" WHERE pk > ?')).toBe(false);
    expect(readingOf('SELECT * FROM "orders"."by-status"', PATHS)?.words).toContain("the whole by-status index");
  });

  it("isn't guessed at when it can't be told", () => {
    expect(readingOf("SELECT * FROM t WHERE pk = 1 OR total > 3", PATHS)).toBeNull();
    expect(readingOf('SELECT * FROM "orders"."gone"', PATHS)).toBeNull();
    expect(readingOf("SELECT", PATHS)).toBeNull();
  });

  it("starts from a statement per way to ask", () => {
    const starters = startersFor("orders", PATHS);
    expect(starters.map((starter) => starter.label)).toEqual(["By pk", "By status, on by-status", "Any items"]);
    expect(starters.map((starter) => isByKey(starter.statement))).toEqual([true, true, false]);
  });
});

import { describe, expect, it } from "vitest";
import { askable, listSays, readAskable, runsSays, thingsCited, verdictSays } from "./onScreen";

describe("what a page says", () => {
  it("is its verdict, with the detail and first findings for the model", () => {
    const verdict = { headline: "Failed at ResizeImage", detail: "Killed on both tries.", tone: "bad" };
    const findings = ["one", "two", "three", "four"].map((message) => ({ message }));
    expect(verdictSays(verdict, findings)).toEqual({
      text: "Failed at ResizeImage.",
      more: "Killed on both tries. one. two. three.",
      tone: "bad",
    });
  });

  it("is a list's worst line, and how many need a look", () => {
    const lines = [
      { name: "orders", tone: "warn", headline: "orders has no backups" },
      { name: "sessions", tone: "bad", why: "Turned away 12 writes" },
      { name: "audit", tone: "ok" },
    ];
    const says = listSays(lines, "tables");
    expect(says?.text).toBe("sessions: Turned away 12 writes. 2 of 3 tables need a look.");
    expect(says).toMatchObject({ more: "orders has no backups.", tone: "bad" });
    expect(listSays([{ name: "a", tone: "ok" }], "tables")?.tone).toBe("ok");
    expect(listSays([], "tables")).toBeNull();
  });

  it("counts the runs that failed, and says with what when they agree", () => {
    const failed = { status: "failed" as const, error: { summary: "KeyError: 'id'" } };
    const fine = { status: "ok" as const, error: null };
    expect(runsSays([failed, fine, failed])?.text).toBe("2 of the 3 runs read failed: KeyError: 'id'.");
    expect(runsSays([failed, { status: "timeout", error: null }, fine])?.text).toContain("2 of the 3 runs read failed");
    expect(runsSays([fine, fine])?.text).toBe("None of the 2 runs read failed.");
    expect(runsSays([])).toBeNull();
  });
});

describe("pointing at a thing", () => {
  it("reads back what a row says it is, and nothing else", () => {
    const row = askable("run", "c0ffee00-1d2e", { key: "request_id", text: "run c0ffee00" });
    expect(readAskable(row["data-ask"])).toEqual({
      what: "run",
      part: { key: "request_id", value: "c0ffee00-1d2e", text: "run c0ffee00" },
    });
    expect(readAskable("{oops")).toBeNull();
    expect(readAskable(null)).toBeNull();
  });
});

describe("thingsCited", () => {
  const rows = ["orders-etl", "report-api", "images", "sync", "audit"];

  it("lights what the call names, else the few its result holds", () => {
    expect(thingsCited({ call: "function_errors('orders-etl')", result: { also: "report-api" } }, rows)).toEqual([
      "orders-etl",
    ]);
    expect(thingsCited({ call: "function_health()", result: { worst: ["report-api"] } }, rows)).toEqual(["report-api"]);
  });

  it("lights nothing for a call that read every row, or one that isn't here", () => {
    expect(thingsCited({ call: "function_health()", result: rows }, rows)).toEqual([]);
    expect(thingsCited({ call: "find_buckets()", result: null }, rows)).toEqual([]);
  });
});

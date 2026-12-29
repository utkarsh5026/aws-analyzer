import { describe, expect, it } from "vitest";
import type { AccessPath, AdvicePage, AdvisedWay, IndexIdea, ItemsPage } from "../api/dynamodb";
import {
  type AdviceNeed,
  adviceAddress,
  adviceDraft,
  advisorRoute,
  comparedWords,
  exampleNeeds,
  fieldChoices,
  finishedNeed,
  indexCostWords,
  needOf,
  needsIndex,
  needWords,
  triedWords,
  wayRoute,
  whyNoAdvice,
} from "./queryAdvisor";
import { parseRoute } from "./route";

const NEED: AdviceNeed = {
  known: [{ attribute: "status", op: "=", value: "paid" }],
  order: "created",
  isDescending: true,
  count: "20",
};

const WAY: AdvisedWay = {
  kind: "query",
  index: "by-status",
  keys: ["status is paid"],
  filters: [],
  in_code: [],
  is_ordered: true,
  notes: [],
  measured: { items: 20, scanned: 20, read_units: 2, is_partial: false },
  asked: { index: "by-status", partition: "paid", op: "=", sort: "", descending: true, where: "" },
  snippets: [],
};

describe("what the advisor is asked", () => {
  it("keeps the need in the address", () => {
    expect(needOf(parseRoute(advisorRoute("orders", NEED)).args)).toEqual(NEED);
  });

  it("asks the server the same, a direction only with an order", () => {
    const asked = new URL(adviceAddress("orders", NEED), "http://x/");
    expect(asked.pathname).toMatch(/dynamodb\/advice\/orders$/);
    expect(asked.searchParams.get("known")).toBe('[["status","=","paid"]]');
    expect(asked.searchParams.get("descending")).toBe("true");
    expect(adviceAddress("orders", { ...NEED, order: "" })).not.toContain("descending");
  });

  it("says what's missing, and drops rows left empty", () => {
    const empty = { attribute: " ", op: "=", value: "" };
    expect(whyNoAdvice({ ...NEED, known: [empty] })).toContain("one thing you know");
    expect(whyNoAdvice({ ...NEED, known: [{ ...empty, value: "x" }] })).toBe("Which attribute is x?");
    expect(whyNoAdvice({ ...NEED, known: [{ ...empty, attribute: "pk" }] })).toContain("example value for pk");
    expect(whyNoAdvice({ ...NEED, known: [{ attribute: "pk", op: "exists", value: "" }] })).toBe("");
    expect(whyNoAdvice({ ...NEED, count: "some" })).toContain("whole number");
    expect(finishedNeed({ ...NEED, known: [...NEED.known, empty] }).known).toEqual(NEED.known);
  });
});

describe("what a way takes", () => {
  it("opens as the same read on the Items tab", () => {
    const { args } = parseRoute(wayRoute("orders", WAY));
    expect(args).toMatchObject({ index: "by-status", pk: "paid", desc: "1" });
  });

  it("is said in words", () => {
    expect(triedWords(WAY)).toBe("20 items read, all of them wanted");
    expect(triedWords({ ...WAY, measured: { items: 0, scanned: 1, read_units: 1, is_partial: false } })).toBe(
      "1 item read to find 0",
    );
    expect(triedWords({ ...WAY, measured: { items: 1, scanned: 900, read_units: 1, is_partial: true } })).toContain(
      "the whole read takes more",
    );
  });

  it("is compared with a scan only when that's known and worth saying", () => {
    const advice = { scan_units: 6000 } as AdvicePage;
    expect(comparedWords(WAY, advice)).toBe("3,000× less than reading the whole table");
    expect(comparedWords(WAY, { scan_units: 3 } as AdvicePage)).toBe("");
    expect(comparedWords({ ...WAY, measured: null }, advice)).toBe("");
  });

  it("says what an index costs, and when its writes aren't in it", () => {
    const idea = { storage_monthly: 1, writes_monthly: 2.5, build_cost: 0.001 } as IndexIdea;
    expect(indexCostWords(idea)).toContain("and under $0.01 once to build it.");
    expect(indexCostWords({ ...idea, storage_monthly: 0, writes_monthly: 0 })).toMatch(/^Under \$0.01 a month/);
    expect(indexCostWords({ ...idea, writes_monthly: null, build_cost: 0 })).toContain("without its writes");
  });
});

describe("the fields to pick from", () => {
  const paths = [
    { index: "", partition_key: "pk", sort_key: "sk" },
    { index: "by-status", partition_key: "status", sort_key: "created" },
  ] as AccessPath[];
  const cell = (type: string, text: string) => ({ type, text });
  const seen = {
    columns: ["pk", "sk", "address", "email"],
    rows: [
      { cells: { pk: cell("S", "USER#1"), address: cell("M", "{}") } },
      { cells: { status: cell("S", "paid"), email: cell("S", "a@x.com") } },
    ],
  } as unknown as ItemsPage;

  it("are the keys' first, each with a value it has that can be typed", () => {
    expect(fieldChoices(paths, seen)).toEqual([
      { name: "pk", isKey: true, example: "USER#1" },
      { name: "sk", isKey: true, example: "" },
      { name: "status", isKey: true, example: "paid" },
      { name: "created", isKey: true, example: "" },
      { name: "address", isKey: false, example: "" },
      { name: "email", isKey: false, example: "a@x.com" },
    ]);
  });

  it("are the keys' alone before any item is read", () => {
    expect(fieldChoices(paths, null).map((field) => field.name)).toEqual(["pk", "sk", "status", "created"]);
    expect(exampleNeeds(paths, fieldChoices(paths, null))).toEqual([]);
  });

  it("make examples with real values: by an index, by the table's key, and by no key", () => {
    expect(exampleNeeds(paths, fieldChoices(paths, seen)).map(needWords)).toEqual([
      "20 items where status is paid, by created, highest or newest first",
      "All items where pk is USER#1",
      "All items where email is a@x.com",
    ]);
  });
});

describe("the answer as a query", () => {
  const advice = {
    verdict: { headline: "Query the index by-status", detail: "It reads only those.", tone: "ok" },
    ways: [WAY],
    index: null,
    no_index: "",
    scan_units: 6000,
  } as unknown as AdvicePage;

  it("has the best way's numbers, what it stops at and its price", () => {
    const draft = adviceDraft(advice, "orders", NEED, 0.001);
    expect(draft).toMatchObject({ title: "Query the index by-status", cautions: [] });
    expect(draft?.steps).toMatchObject([
      {
        operation: "query",
        index: "by-status",
        by: "status is paid",
        limit: 20,
        found: 20,
        read_units: 2,
        cost: 0.002,
      },
    ]);
    expect(adviceDraft(advice, "orders", NEED, null)?.steps[0]?.cost).toBeNull();
    expect(adviceDraft({ ...advice, ways: [] }, "orders", NEED, null)).toBeNull();
  });

  it("doesn't stop early when items are left out after they're read", () => {
    const filtered = { ...WAY, filters: ["total > 3"] };
    expect(adviceDraft({ ...advice, ways: [filtered] }, "orders", NEED, 1)?.steps[0]?.limit).toBe(0);
  });

  it("prices a scan it only started as the whole table, and leads with the index that saves it", () => {
    const measured = { items: 1, scanned: 900, read_units: 128, is_partial: true };
    const scan = { ...WAY, kind: "scan", index: "", keys: [], filters: ["status is paid"], measured };
    const warned = { ...advice, ways: [scan], index: {} as IndexIdea, verdict: { ...advice.verdict, tone: "warn" } };
    expect(adviceDraft(warned, "orders", NEED, 0.001)?.steps[0]).toMatchObject({ whole_units: 6000, cost: 6 });
    expect(needsIndex(warned)).toBe(true);
    expect(needsIndex(advice)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { AdvicePage, AdvisedWay, IndexIdea } from "../api/dynamodb";
import {
  type AdviceNeed,
  adviceAddress,
  advisorRoute,
  comparedWords,
  finishedNeed,
  indexCostWords,
  needOf,
  triedWords,
  wayName,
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

  it("is named and said in words", () => {
    expect(wayName(WAY)).toBe("Query on by-status");
    expect(wayName({ ...WAY, kind: "get", index: "" })).toBe("Get on the table");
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

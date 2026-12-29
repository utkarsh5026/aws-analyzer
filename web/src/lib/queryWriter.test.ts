import { describe, expect, it } from "vitest";
import type { AccessPath, TablePage } from "../api/dynamodb";
import type { QueryDraft, QueryStep, WriterRequest, WriterTurn } from "../api/queryWriter";
import {
  askModeOf,
  draftNumbers,
  moneyWords,
  requestWords,
  shownVersion,
  startersFor,
  stepWords,
  triedWords,
  versionsOf,
  wasteWords,
  whyNotAsk,
  writerRoute,
} from "./queryWriter";
import { parseRoute } from "./route";
import { tableTabOf } from "./tablePage";

const STEP: QueryStep = {
  read: 1,
  why: "",
  operation: "query",
  table: "orders",
  index: "by-status",
  by: "status is FAILED",
  filter: "",
  attributes: "",
  limit: 20,
  descending: true,
  found: 8,
  examined: 8,
  read_units: 2,
  is_partial: false,
  whole_units: null,
  cost: 0.000_25,
  notes: [],
  snippets: [],
};

const DRAFT: QueryDraft = {
  title: "Failed orders",
  summary: "",
  steps: [STEP],
  program: "",
  problems: [],
  changes: [],
  cautions: [],
  index: null,
};

const REQUEST: WriterRequest = { words: "", code: "", error: "", shares_values: false };

function turn(number: number, draft: QueryDraft | null): WriterTurn {
  return {
    number,
    words: "w",
    code: "",
    error: "",
    answer: [],
    calls: [],
    draft,
    seconds: 1,
    cost: null,
    problem: "",
    stopped: "",
  };
}

function path(index: string, partition: string, sort: string): AccessPath {
  return { index, partition_key: partition, sort_key: sort } as AccessPath;
}

function page(paths: AccessPath[]): TablePage {
  return { table: { name: "orders" }, paths } as TablePage;
}

describe("the requests to start from", () => {
  it("come from the table's indexes first, then ask what no key answers", () => {
    const starters = startersFor(page([path("", "pk", "sk"), path("by-status", "status", "created")]));
    expect(starters[0]).toBe("The 20 newest for one status, by created");
    expect(starters[1]).toBe("Everything under one pk, in order of sk");
    expect(starters[2]).toBe("How many items are there for each status?");
  });

  it("are there for a table with only a partition key", () => {
    expect(startersFor(page([path("", "id", "")]))[0]).toBe("Everything with one id");
  });
});

describe("a request", () => {
  it("needs words to write from, and a query to check", () => {
    expect(whyNotAsk(REQUEST, false)).not.toBe("");
    expect(whyNotAsk({ ...REQUEST, words: "failed orders" }, false)).toBe("");
    expect(whyNotAsk({ ...REQUEST, words: "it fails" }, true)).toBe("Paste the query first");
    expect(whyNotAsk({ ...REQUEST, code: "table.query()" }, true)).toBe("");
  });

  it("asks what's wrong when a query came without words", () => {
    expect(requestWords({ words: " " })).toBe("What's wrong with this query?");
  });

  it("has an address for each side of the tab", () => {
    expect(parseRoute(writerRoute("orders", "check")).args).toMatchObject({ tab: "query", mode: "check" });
  });

  it("opens the side an address asks for, the two old tabs' too", () => {
    expect(askModeOf({ tab: "query" })).toBe("");
    expect(askModeOf({ tab: "query", mode: "fields" })).toBe("fields");
    expect(askModeOf({ tab: "advisor" })).toBe("fields");
    expect(askModeOf({ tab: "writer", mode: "check" })).toBe("check");
    expect(tableTabOf({ tab: "advisor" }).key).toBe("query");
    expect(tableTabOf({ tab: "writer" }).key).toBe("query");
  });
});

describe("the versions of a query", () => {
  const turns = [turn(1, DRAFT), turn(2, null), turn(3, DRAFT)];

  it("are the turns that wrote one", () => {
    expect(versionsOf(turns).map((each) => each.number)).toEqual([1, 3]);
  });

  it("show the newest until one is picked", () => {
    expect(shownVersion(turns, 0)?.number).toBe(3);
    expect(shownVersion(turns, 1)?.number).toBe(1);
    expect(shownVersion([turn(1, null)], 0)).toBeNull();
  });
});

describe("a query's numbers", () => {
  it("add up its reads, a Scan as the whole table", () => {
    const scan = { ...STEP, operation: "scan", examined: 100, found: 3, whole_units: 500, is_partial: true };
    const numbers = draftNumbers({ ...DRAFT, steps: [STEP, scan] });
    expect(numbers).toMatchObject({ found: 11, examined: 108, units: 502, isPartial: true });
    expect(wasteWords(numbers)).toBe("97 read and left out");
    expect(moneyWords(numbers)).toBe("$0.50");
  });

  it("say nothing of money on provisioned capacity", () => {
    expect(moneyWords(draftNumbers({ ...DRAFT, steps: [{ ...STEP, cost: null }] }))).toBe("in your capacity");
  });

  it("put a read in words", () => {
    expect(stepWords(STEP)).toBe("Query on the index by-status, highest or newest first, at most 20");
    expect(triedWords(STEP)).toBe("8 items, 2 read units");
  });
});

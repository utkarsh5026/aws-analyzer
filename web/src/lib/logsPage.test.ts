import { describe, expect, it } from "vitest";
import type { ListedGroup, PageLine } from "../api/logs";
import {
  ALL_LINES,
  groupLinesPage,
  keptWords,
  LINES_KEPT,
  linesAddress,
  linesPage,
  linesShown,
  lineTime,
  listedGroups,
  liveLinesAddress,
  markedParts,
  runLink,
  searchFromArgs,
  toggleGroup,
  withNewLines,
} from "./logsPage";
import { parseRoute } from "./route";

const NOW = new Date("2026-12-23T12:00:00Z");

function line(id: string, more: Partial<PageLine> = {}): PageLine {
  return {
    id,
    time: `2026-12-23T11:00:${id.padStart(2, "0")}Z`,
    group: "/aws/lambda/etl",
    label: "etl",
    stream: "s",
    level: "",
    headline: id,
    message: id,
    fields: [],
    request_id: "",
    function: "etl",
    shape: id,
    problem: null,
    ...more,
  };
}

function group(name: string, more: Partial<ListedGroup> = {}): ListedGroup {
  return {
    name,
    label: name,
    kind: "other",
    kind_label: "Your own",
    stored_bytes: 0,
    retention_days: null,
    created: null,
    log_class: "STANDARD",
    is_readable: true,
    lines: null,
    bytes: null,
    trend: [],
    storage_cost: 0,
    monthly_cost: null,
    findings: [],
    ...more,
  };
}

describe("a search and its address", () => {
  it("keeps what's searched in the address and leaves out what's the default", () => {
    const search = searchFromArgs({}, NOW);
    expect(linesPage(search)).toBe("#/cloudwatch_logs/lines");
    const args = { since: "24h", q: 'a "b c"', errors: "true", groups: "/x,/y" };
    expect(parseRoute(linesPage(searchFromArgs(args, NOW))).args).toEqual(args);
  });

  it("asks the server for the same, and Live for all but the time", () => {
    const search = searchFromArgs({ since: "2026-12-20", until: "2026-12-21", q: "boom", kind: "lambda" }, NOW);
    expect(Object.fromEntries(new URL(linesAddress(search, NOW), "http://x/").searchParams)).toEqual({
      since: "2026-12-20T00:00:00Z",
      until: "2026-12-22T00:00:00Z",
      q: "boom",
      kind: "lambda",
    });
    expect(liveLinesAddress(search)).toBe("api/live/cloudwatch_logs/lines?q=boom&kind=lambda");
  });

  it("names groups instead of a kind once some are picked", () => {
    const search = { ...searchFromArgs({ kind: "lambda" }, NOW), groups: toggleGroup(["/a"], "/b") };
    expect(parseRoute(linesPage(search)).args).toEqual({ groups: "/a,/b" });
    expect(toggleGroup(["/a", "/b"], "/a")).toEqual(["/b"]);
    expect(parseRoute(groupLinesPage(["/a"])).args).toEqual({ groups: "/a" });
  });
});

describe("the lines shown", () => {
  const lines = [line("9", { problem: 0 }), line("5"), line("1", { problem: 1 })];

  it("are all of them, one problem's, or a slice of time's", () => {
    expect(linesShown(lines, ALL_LINES)).toHaveLength(3);
    expect(linesShown(lines, { problem: 0, slice: null }).map((each) => each.id)).toEqual(["9"]);
    const slice = { start: "2026-12-23T11:00:00Z", end: "2026-12-23T11:00:05Z" };
    expect(linesShown(lines, { problem: null, slice }).map((each) => each.id)).toEqual(["5", "1"]);
  });

  it("take Live's new ones first, each once, and never too many", () => {
    expect(withNewLines(lines, [line("9")])).toBe(lines);
    expect(withNewLines(lines, [line("7"), line("12")]).map((each) => each.id)).toEqual(["12", "9", "7", "5", "1"]);
    const many = Array.from({ length: LINES_KEPT }, (_, index) => line(`old${index}`));
    expect(withNewLines(many, [line("3")])).toHaveLength(LINES_KEPT);
  });

  it("mark the words searched for in any case, whatever they hold", () => {
    expect(markedParts("a (B) c", ["(b)"])).toEqual([
      { text: "a ", isMarked: false },
      { text: "(B)", isMarked: true },
      { text: " c", isMarked: false },
    ]);
    expect(markedParts("a", [])).toEqual([{ text: "a", isMarked: false }]);
  });

  it("open a Lambda run by its request, or the function when it names none", () => {
    expect(runLink(line("1", { request_id: "r", function: "" }))).toBeNull();
    expect(runLink(line("1"))?.label).toBe("Its function's runs");
    const link = runLink(line("1", { request_id: "r-1" }));
    expect(link?.label).toBe("The whole run");
    expect(parseRoute(link?.href ?? "").args).toEqual({ tab: "logs", request: "r-1" });
  });

  it("say the day only when it isn't today", () => {
    const now = new Date(2026, 11, 23, 12);
    expect(lineTime(new Date(2026, 11, 23, 9, 5, 7).toISOString(), now)).toBe("09:05:07");
    expect(lineTime(new Date(2026, 11, 22, 9, 5, 7).toISOString(), now)).toBe("12/22 09:05:07");
  });
});

describe("the log groups", () => {
  const groups = [
    group("/b", { stored_bytes: 5, storage_cost: 1 }),
    group("/a", { stored_bytes: 1, monthly_cost: 9, lines: 3, kind: "lambda" }),
  ];

  it("are found by name and kind, and ordered", () => {
    const names = (options: Parameters<typeof listedGroups>[1]) =>
      listedGroups(groups, options).map((each) => each.name);
    expect(names({ words: "", kind: "", order: "cost" })).toEqual(["/a", "/b"]);
    expect(names({ words: "", kind: "", order: "stored" })).toEqual(["/b", "/a"]);
    expect(names({ words: "", kind: "", order: "name" })).toEqual(["/a", "/b"]);
    expect(names({ words: "B", kind: "", order: "lines" })).toEqual(["/b"]);
    expect(names({ words: "", kind: "lambda", order: "lines" })).toEqual(["/a"]);
  });

  it("say how long they keep lines", () => {
    expect([keptWords(null), keptWords(1), keptWords(3653)]).toEqual(["For ever", "1 day", "3,653 days"]);
  });
});

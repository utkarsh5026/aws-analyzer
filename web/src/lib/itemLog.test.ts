import { describe, expect, it } from "vitest";
import type { ItemRow } from "../api/dynamodb";
import { lineOf, logRuns, logShape, timeOf, timeWords } from "./itemLog";

const KEYS = ["order", "log_key"];
const START = "2026-12-30T07:24:44.000Z";

function rowOf(cells: Record<string, string>): ItemRow {
  const shown = Object.fromEntries(Object.entries(cells).map(([name, text]) => [name, { text, type: "S" }]));
  return { key: cells.log_key ?? "", size: 1, cells: shown, whole: {}, left_out: [] };
}

function line(second: number, step: string, more: Record<string, string> = {}): ItemRow {
  const time = `2026-12-30T07:24:${second}.000Z`;
  const run = more.run ?? "run-1";
  return rowOf({
    order: "7",
    log_key: `${run}#${time}#${second}`,
    time,
    started: START,
    level: "INFO",
    message: `line ${second}`,
    step,
    logger: second % 2 ? "handler" : "client",
    request: `${second}`,
    ...more,
  });
}

const LINES = [line(45, "unzip"), line(46, "unzip"), line(47, "price"), line(48, "price", { level: "ERROR" })];

describe("whether items are a log's lines", () => {
  it("finds the attributes by what they hold, and groups by the one that holds for several lines", () => {
    expect(logShape(LINES, KEYS)).toEqual({
      time: "time",
      level: "level",
      message: "message",
      group: "step",
      start: "started",
    });
  });

  it("doesn't group by an attribute that comes and goes, such as the logger", () => {
    const loggers = ["client", "handler", "handler", "client", "client", "handler", "handler"];
    const rows = loggers.map((logger, at) => line(45 + at, "unzip", { logger }));
    expect(logShape(rows, KEYS)?.group).toBe("");
  });

  it("isn't one without a level, or for orders with a status", () => {
    const order = (at: number) => rowOf({ order: `${at}`, log_key: "x", status: "paid", time: START, message: "hi" });
    expect(logShape([order(1), order(2), order(3)], KEYS)).toBeNull();
  });
});

describe("the lines of a log", () => {
  const shape = logShape(LINES, KEYS);
  if (!shape) throw new Error("the lines aren't read as a log");

  it("groups them in a run, each from when it started", () => {
    const [run, ...others] = logRuns(LINES, KEYS, shape);
    expect(others).toEqual([]);
    expect(run?.start).toBe(START);
    expect(run?.groups.map(({ name, lines }) => [name, lines.length])).toEqual([
      ["unzip", 2],
      ["price", 2],
    ]);
    expect(run?.groups[1]?.lines[1]).toMatchObject({ level: "error", when: "+4.00 s", at: 3 });
  });

  it("keeps two runs under one key apart", () => {
    const rows = [...LINES, line(50, "unzip", { run: "run-2" })];
    expect(logRuns(rows, KEYS, shape).map(({ id }) => id)).toEqual(["7#run-1", "7#run-2"]);
  });

  it("keeps newest first when that's how they were read, and sorts what has no order", () => {
    const seconds = (rows: ItemRow[]) =>
      logRuns(rows, ["order"], { ...shape, group: "" })[0]?.groups[0]?.lines.map(({ message }) => message.slice(-2));
    expect(seconds([...LINES].reverse())).toEqual(["48", "47", "46", "45"]);
    expect(seconds([2, 0, 3, 1].map((at) => LINES[at] as ItemRow))).toEqual(["45", "46", "47", "48"]);
  });

  it("says the time of day when nothing says when the run started", () => {
    expect(lineOf(LINES[0] as ItemRow, 0, { ...shape, start: "" }).when).toBe("07:24:45.000");
  });
});

it("reads a time by what's written, and names a zone only when it does", () => {
  expect(timeOf("2026-12-30 07:24:44")).toBe(Date.parse(START));
  expect(timeOf("1779962531")).toBe(1_779_962_531_000);
  expect(timeOf("INTAKE")).toBeNaN();
  expect(timeWords(START)).toBe("30 Dec 2026, 07:24:44 UTC");
  expect(timeWords("2026-12-30 07:24:44")).toBe("30 Dec 2026, 07:24:44");
});

import { describe, expect, it } from "vitest";
import type { PageLine } from "../api/logs";
import type { RunInfo } from "../api/types";
import {
  BARS,
  boardVerdict,
  firstStretches,
  type Happening,
  keepsLiveLine,
  laneDots,
  linesOfRuns,
  liveBoard,
  problemWords,
  runHappenings,
  stretchesOf,
  withHappenings,
} from "./liveBoard";

const NOW = Date.parse("2026-12-24T19:07:30Z");
const SECOND = 1000;

function error(secondsAgo: number, shape = "Timeout after <n> s", place = "checkout-api"): Happening {
  const headline = shape.replace("<n>", "30");
  return { key: `${shape}${secondsAgo}`, at: NOW - secondsAgo * SECOND, isError: true, shape, headline, place };
}

function fine(secondsAgo: number): Happening {
  return { ...error(secondsAgo, "ok"), key: `ok${secondsAgo}`, isError: false };
}

function boardOf(happenings: Happening[], known: string[] = [], from = 0) {
  return liveBoard({ happenings, known: new Set(known), now: NOW, from });
}

function verdictOf(happenings: Happening[], known: string[] = [], isPartial = false) {
  return boardVerdict({ board: boardOf(happenings, known), noun: "line", hasRead: true, isPartial });
}

function line(id: string, secondsAgo: number, more: Partial<PageLine> = {}): PageLine {
  return {
    id,
    time: new Date(NOW - secondsAgo * SECOND).toISOString(),
    group: "/ecs/api",
    label: "api",
    stream: "s",
    level: "info",
    headline: `took ${id} ms`,
    message: `took ${id} ms`,
    fields: [],
    request_id: "",
    function: "",
    shape: "took <n> ms",
    problem: null,
    ...more,
  };
}

describe("liveBoard", () => {
  it("counts each happening in its bar, the newest in the last", () => {
    const board = boardOf([fine(0), error(1), fine(599), fine(700)]);
    expect(board.bars).toHaveLength(BARS);
    expect(board.bars[BARS - 1]).toEqual({ count: 2, errors: 1 });
    expect(board.bars[0]).toEqual({ count: 1, errors: 0 });
    expect([board.count, board.errors, board.most]).toEqual([3, 1, 2]);
  });

  it("begins no earlier than what was read", () => {
    expect(boardOf([], [], NOW - 120 * SECOND).start).toBe(NOW - 120 * SECOND);
    expect(boardOf([], [], NOW).start).toBe(NOW - 60 * SECOND);
  });

  it("puts new errors first, then the ones still coming, then the quiet ones", () => {
    const board = boardOf([error(400, "quiet"), error(20, "old"), error(30, "old"), error(5, "new")], ["old", "quiet"]);
    expect(board.problems.map(({ shape, state }) => [shape, state])).toEqual([
      ["new", "new"],
      ["old", "coming"],
      ["quiet", "quiet"],
    ]);
  });

  it("says a problem in its own words once, and in what they share after that", () => {
    expect(boardOf([error(5)]).problems.map(problemWords)).toEqual(["Timeout after 30 s"]);
    expect(boardOf([error(5), error(9)]).problems.map(problemWords)).toEqual(["Timeout after … s"]);
  });

  it("keeps each happening once, and drops the ones too old to show", () => {
    expect(withHappenings([fine(5), fine(601)], [fine(5), fine(1)], NOW).map((each) => each.key)).toEqual([
      "ok5",
      "ok1",
    ]);
  });

  it("draws one dot for the times that fall together", () => {
    expect(laneDots([0, 1, 500, 1000], 0, 1000)).toEqual([0, 50, 100]);
  });
});

describe("boardVerdict", () => {
  it("leads with a new error that keeps coming", () => {
    const verdict = verdictOf([error(130), error(6), error(4, "old")], ["old"]);
    expect(verdict.headline).toBe("A new error began 2 min ago and is still coming");
    expect(verdict.detail).toBe("Timeout after … s · 2× in checkout-api, and 1 other");
    expect(verdict.tone).toBe("bad");
  });

  it("says when a new one came once, stopped, or isn't alone", () => {
    expect(verdictOf([error(6)]).headline).toBe("A new error, 6 s ago");
    expect(verdictOf([error(170), error(120)]).headline).toBe("A new error came 2 times, the last 2 min ago");
    expect(verdictOf([error(6), error(6, "another")]).headline).toBe("2 new errors");
  });

  it("tells an older error from a new one", () => {
    expect(verdictOf([error(6)], ["Timeout after <n> s"])).toMatchObject({
      tone: "warn",
      headline: "Nothing new, but an older error is still coming",
    });
  });

  it("says how long it has been calm, and that nothing is failing only when all of it was read", () => {
    expect(verdictOf([error(300), fine(3)]).headline).toBe("No error for 5 min");
    expect(verdictOf([fine(3)])).toMatchObject({ tone: "ok", headline: "Nothing is failing" });
    expect(verdictOf([fine(3)], [], true)).toMatchObject({ tone: "note", headline: "No error among the lines read" });
    expect(verdictOf([]).headline).toBe("No line yet");
  });
});

describe("stretchesOf", () => {
  const boom = { level: "error", shape: "boom" };
  const lines = [line("1", 1), line("2", 2), line("3", 3, boom), line("4", 40)];

  it("puts quiet minutes under one heading and folds what says the same in them", () => {
    const [only, ...others] = stretchesOf(lines, true);
    expect(others).toEqual([]);
    expect([only?.lines, only?.errors, only?.folds.map((fold) => fold.lines.length)]).toEqual([4, 1, [3, 1]]);
    expect([only?.start, only?.end].map((at) => new Date(at ?? 0).toISOString().slice(11, 16))).toEqual([
      "19:06",
      "19:07",
    ]);
  });

  it("gives a busy minute a heading of its own, which a new line doesn't move", () => {
    const busy = Array.from({ length: 9 }, (_, index) => line(`b${index}`, 40 + index));
    const before = stretchesOf(busy, true);
    const after = stretchesOf([line("1", 1), ...busy], true);
    expect(after.map((stretch) => stretch.lines)).toEqual([1, 9]);
    expect(after[1]).toEqual(before[0]);
  });

  it("never covers more than ten minutes", () => {
    expect(stretchesOf([line("1", 1), line("2", 900)], true)).toHaveLength(2);
  });

  it("keeps every line apart when it isn't folding", () => {
    expect(stretchesOf(lines, false)[0]?.folds).toHaveLength(4);
  });

  it("shows whole headings, and counts the rows left", () => {
    const { shown, left } = firstStretches(stretchesOf([line("1", 1), line("2", 900)], true), 1);
    expect([shown.length, left]).toEqual([1, 1]);
  });
});

it("keeps a line by the words, the error picked and its level", () => {
  const all = { matches: () => true, errorsOnly: false, picked: "", showsPlatform: false };
  const failed = line("1", 1, { level: "error", shape: "boom" });
  expect(keepsLiveLine(failed, { ...all, picked: "boom" })).toBe(true);
  expect(keepsLiveLine(failed, { ...all, picked: "other" })).toBe(false);
  expect(keepsLiveLine(line("1", 1), { ...all, errorsOnly: true })).toBe(false);
  expect(keepsLiveLine(line("1", 1, { level: "platform" }), all)).toBe(false);
  expect(keepsLiveLine(failed, { ...all, matches: (text) => text.includes("api took") })).toBe(true);
});

it("counts a failed run when it ended, and turns runs into lines", () => {
  const run = {
    key: "s|r",
    request_id: "r",
    stream: "s",
    start: "2026-12-24T19:00:00Z",
    end: "2026-12-24T19:00:09Z",
    error: { kind: "KeyError", summary: "KeyError: 'a'", shape: "KeyError: 'a'" },
    lines: [
      { time: "2026-12-24T19:00:00Z", level: "platform", body: "START", text: "START", headline: "START", fields: [] },
      { time: "2026-12-24T19:00:09Z", level: "", report: true, body: "REPORT", headline: "REPORT", fields: [] },
    ],
  } as unknown as RunInfo;
  expect(runHappenings([run])[0]).toMatchObject({ at: Date.parse(run.end), isError: true, shape: "KeyError: 'a'" });
  expect(linesOfRuns([run], "etl", "/aws/lambda/etl").map((each) => [each.headline, each.level])).toEqual([
    ["REPORT", "platform"],
    ["START", "platform"],
  ]);
});

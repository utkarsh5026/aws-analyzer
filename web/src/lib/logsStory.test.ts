import { describe, expect, it } from "vitest";
import type { EarlierPage, LineBucket, PagePattern, SearchedGroup } from "../api/logs";
import {
  axisMoments,
  axisWords,
  changeOf,
  changeSentence,
  dotSize,
  foundIn,
  lengthWords,
  placeAt,
  sliceBetween,
  tellsNewApart,
  volumeHeight,
  wholeFrom,
} from "./logsStory";

const problem = (key: string, count: number) => ({ key, count }) as PagePattern;
const HOUR = { start: "2026-12-23T10:00:00Z", end: "2026-12-23T11:00:00Z" };

function earlier(counts: Record<string, number>, isWhole = true): EarlierPage {
  return { ...HOUR, counts, is_whole: isWhole } as EarlierPage;
}

const BUCKETS = [0, 1, 2].map(
  (hour) =>
    ({
      start: `2026-12-23T0${hour}:00:00Z`,
      end: `2026-12-23T0${hour + 1}:00:00Z`,
      lines: 10,
      errors: hour,
    }) as LineBucket,
);

describe("an error beside the time before", () => {
  it("is new, more, fewer or the same, and not known while nothing was read", () => {
    expect(changeOf(problem("a", 4), null)).toBe("");
    expect(changeOf(problem("a", 4), earlier({}))).toBe("new");
    expect(changeOf(problem("a", 4), earlier({ a: 2 }))).toBe("more");
    expect(changeOf(problem("a", 4), earlier({ a: 8 }))).toBe("fewer");
    expect(changeOf(problem("a", 4), earlier({ a: 3 }))).toBe("same");
  });

  it("isn't called new when the time before wasn't read whole", () => {
    expect(changeOf(problem("a", 4), earlier({}, false))).toBe("");
    expect(changeSentence([problem("a", 4)], earlier({}, false))).toBe("");
  });

  it("is said in a sentence", () => {
    const both = [problem("a", 4), problem("b", 1)];
    expect(changeSentence(both, null)).toBe("");
    expect(changeSentence(both, earlier({ b: 1 }))).toBe("1 is new: not logged in the hour before");
    expect(changeSentence(both, earlier({}))).toBe("None was logged in the hour before");
    expect(tellsNewApart(both, earlier({ b: 1 }))).toBe(true);
    expect(tellsNewApart(both, earlier({}))).toBe(false);
    expect(changeSentence(both, earlier({ a: 4, b: 1 }))).toBe("All were logged in the hour before too");
  });
});

describe("a stretch of the chart", () => {
  it("runs either way, and stays inside the chart", () => {
    expect(sliceBetween(BUCKETS, 2, 1)).toEqual({ start: BUCKETS[1]?.start, end: BUCKETS[2]?.end });
    expect(sliceBetween([], 0, 0)).toBeNull();
    expect([placeAt(-5, 300, 3), placeAt(150, 300, 3), placeAt(900, 300, 3), placeAt(5, 0, 3)]).toEqual([0, 1, 2, 0]);
  });

  it("counts what's in it", () => {
    const slice = sliceBetween(BUCKETS, 1, 2);
    expect(slice && foundIn(BUCKETS, slice)).toEqual({ lines: 20, errors: 3 });
  });

  it("is said in words", () => {
    const from = (end: string) => lengthWords({ start: "2026-12-20T00:00:00Z", end });
    expect(from("2026-12-20T00:45:00Z")).toBe("45 minutes");
    expect(from("2026-12-20T01:00:00Z")).toBe("1 hour");
    expect(from("2026-12-21T00:00:00Z")).toBe("24 hours");
    expect(from("2026-12-23T00:00:00Z")).toBe("3 days");
  });
});

describe("the chart", () => {
  it("names moments evenly, both ends included", () => {
    expect(axisMoments(HOUR, 3)).toEqual([
      "2026-12-23T10:00:00.000Z",
      "2026-12-23T10:30:00.000Z",
      "2026-12-23T11:00:00.000Z",
    ]);
  });

  it("leaves the seconds out of a long window's times", () => {
    const now = new Date(2026, 11, 23, 12);
    const at = (hour: number, minute: number) => new Date(2026, 11, 23, hour, minute, 5).toISOString();
    expect(axisWords(at(9, 5), { start: at(9, 0), end: at(10, 0) }, now)).toBe("09:05");
    expect(axisWords(at(9, 5), { start: at(9, 5), end: at(9, 6) }, now)).toBe("09:05:05");
  });

  it("keeps a quiet slice in sight beside a busy one", () => {
    expect([volumeHeight(100, 100), volumeHeight(1, 100), volumeHeight(0, 0)]).toEqual([100, 10, 0]);
  });

  it("knows from when every log group is whole", () => {
    const group = (covered_from: string, cut_short = true) => ({ covered_from, cut_short }) as SearchedGroup;
    expect(wholeFrom([group(HOUR.start, false)])).toBeNull();
    expect(wholeFrom([group(HOUR.start), group(HOUR.end)])).toBe(Date.parse(HOUR.end));
  });

  it("draws a dot for one line, a larger one for many, none for none", () => {
    expect(dotSize(0, 9)).toBe(0);
    expect(dotSize(1, 9)).toBeLessThan(dotSize(9, 9));
  });
});

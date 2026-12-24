import { describe, expect, it } from "vitest";
import type { PageLine, TracePage } from "../api/logs";
import {
  clockTicks,
  failedRequests,
  idRequestPage,
  lineRequestPage,
  pauseBefore,
  placeOnClock,
  requestFromArgs,
  requestIdOf,
  requestPage,
  spanWords,
  traceAddress,
  traceClock,
} from "./logsTrace";
import { parseRoute } from "./route";

const NOW = new Date("2026-12-23T12:00:00Z");
const ID = "5b0c9d1e-7a34-4f0e-9c55-0a1b2c3d4e5f";

function line(second: number, more: Partial<PageLine> = {}): PageLine {
  const time = `2026-12-23T11:00:${String(second).padStart(2, "0")}Z`;
  return { id: time, time, group: "/aws/lambda/etl", level: "", request_id: "", ...more } as PageLine;
}

const page = (lines: PageLine[]) => ({ lines }) as TracePage;

describe("a request's address", () => {
  it("holds the line it was picked from, or the time to look in", () => {
    const picked = { id: ID, at: "2026-12-23T11:00:00Z", group: "/aws/lambda/etl" };
    expect(parseRoute(requestPage(requestFromArgs(picked, NOW))).args).toEqual(picked);
    expect(parseRoute(requestPage(requestFromArgs({ id: ID, since: "7d" }, NOW))).args).toEqual({
      id: ID,
      since: "7d",
    });
    expect(parseRoute(idRequestPage(ID)).args).toEqual({ id: ID });
  });

  it("asks the server for the last day unless it's told", () => {
    const params = new URL(traceAddress(requestFromArgs({ id: ID }, NOW), NOW), "http://x/").searchParams;
    expect(Object.fromEntries(params)).toEqual({ id: ID, since: "24h" });
  });

  it("is offered on a line that names its request", () => {
    expect(lineRequestPage(line(1))).toBe("");
    expect(parseRoute(lineRequestPage(line(1, { request_id: ID }))).args.id).toBe(ID);
  });
});

describe("an ID typed in the search", () => {
  it("is told from words", () => {
    expect(requestIdOf(` "${ID}" `)).toBe(ID);
    expect(requestIdOf("1-67691d2a-0123456789abcdef01234567")).not.toBe("");
    for (const words of ["", "timed out", "status:504", "TokenizerErrorHandler", ID.slice(0, 8)]) {
      expect(requestIdOf(words)).toBe("");
    }
  });
});

describe("the request's own clock", () => {
  it("runs from its first line to its last", () => {
    const clock = traceClock(page([line(0), line(10), line(40)]));
    expect(clock.length).toBe(40_000);
    expect(placeOnClock(line(10).time, clock)).toBe(25);
    expect(traceClock(page([]))).toEqual({ began: 0, length: 0 });
    expect(placeOnClock(line(10).time, { began: 0, length: 0 })).toBe(0);
  });

  it("has round ticks, and says lengths shortly", () => {
    expect(clockTicks(30_000)).toEqual([0, 5_000, 10_000, 15_000, 20_000, 25_000, 30_000]);
    expect(clockTicks(0)).toEqual([0]);
    expect([240, 1_234, 29_600, 125_000].map(spanWords)).toEqual(["240 ms", "1.2 s", "30 s", "2m 05s"]);
  });

  it("points out only the pauses that matter", () => {
    expect(pauseBefore(line(30), line(1), 30_000)).toBe(29_000);
    expect(pauseBefore(line(2), line(1), 30_000)).toBe(0);
    expect(pauseBefore(line(2), undefined, 30_000)).toBe(0);
  });
});

describe("the requests that failed", () => {
  it("are each once, by their newest error", () => {
    const lines = [
      line(9, { level: "error", request_id: "a" }),
      line(8, { level: "error", request_id: "a" }),
      line(7, { request_id: "b" }),
      line(6, { level: "error" }),
    ];
    expect(failedRequests(lines).map((each) => each.id)).toEqual([line(9).id]);
  });
});

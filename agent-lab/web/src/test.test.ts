import { describe, expect, it } from "vitest";
import type { Answer, Call, LabEvent, Mark, Verdict } from "./api";
import { findQuote, plainQuote } from "./quote";
import { placed, scaleFor } from "./scale";
import { applyEvent, byKind, EMPTY_TEST, followed, markerDoubt, stageOf, verdictOf } from "./test";

const after = (events: LabEvent[]) => events.reduce(applyEvent, EMPTY_TEST);

function question(number: number, at = 1): LabEvent {
  const points = [{ says: "50 calls failed.", facts: ["orders-etl.calls"] }];
  return { kind: "question", at, data: { number, kind: "look_up", about: "orders-etl", text: `${number}?`, points } };
}

const asking = (number: number, at: number): LabEvent => ({ kind: "asking", at, data: { number } });
const ended: LabEvent = { kind: "ended", at: 20, data: { state: "done" } };

function marked(number: number, verdict: Verdict): LabEvent {
  const mark: Mark = { verdict, why: "", points: [], wrong_claims: [] };
  return { kind: "marked", at: 9, data: { number, mark, slips: [] } };
}

function calling(number: number, at: number, state: Call["state"]): LabEvent {
  const call = { key: "a", ref: 1, words: "", code: "", state, seconds: 0, summary: "", error: "", covered: "" };
  return {
    kind: "step",
    at,
    data: { number, step: { kind: "tool", text: "", call: { ...call, result: "", is_cut: false } } },
  };
}

describe("a test from its events", () => {
  it("keeps questions in order, each with the moments it moved on", () => {
    const answered: LabEvent = { kind: "answered", at: 7, data: { number: 3, answer: {} as Answer } };
    const test = after([question(3), question(1), asking(3, 2), answered, marked(1, "right")]);
    expect(test.items.map((item) => [item.question.number, stageOf(item)])).toEqual([
      [1, "marked"],
      [3, "marking"],
    ]);
    expect(test.items[1]).toMatchObject({ askedAt: 2, answeredAt: 7, markedAt: null });
  });

  it("ends the call that started rather than adding another", () => {
    const test = after([question(1), calling(1, 3, "running"), calling(1, 5, "done")]);
    expect(test.items[0]?.steps).toHaveLength(1);
    expect(test.items[0]?.steps[0]).toMatchObject({ from: 3, to: 5 });
  });

  it("follows the question answered longest, then the first that isn't right", () => {
    const running = [question(1), question(2), question(3), marked(1, "wrong"), asking(3, 2), asking(2, 4)];
    expect(followed(after(running).items)?.question.number).toBe(3);
    expect(followed(after([question(1), question(2), marked(1, "right"), marked(2, "partly")]).items)).toMatchObject({
      question: { number: 2 },
    });
  });
});

describe("what it came to", () => {
  it("says how many are right and what went wrong with the rest", () => {
    const events = [question(1), question(2), question(3), marked(1, "right"), marked(2, "wrong"), marked(3, "partly")];
    expect(verdictOf(after(events)).headline).toBe("1 of 3 answers so far is right");
    expect(verdictOf(after([...events, ended]))).toEqual({
      headline: "1 of 3 answers is right",
      detail: "1 is wrong and 1 left something out.",
    });
    expect(byKind(after(events).items)).toEqual([{ kind: "look_up", right: 1, marked: 3 }]);
  });

  it("says when fewer questions could be written than were asked for", () => {
    const writing: LabEvent = { kind: "writing", at: 1, data: { count: 3 } };
    const { detail } = verdictOf(after([writing, question(1), marked(1, "right"), ended]));
    expect(detail).toBe("2 of the 3 questions asked for couldn't be written.");
  });

  it("says why a test that couldn't run didn't", () => {
    const problem: LabEvent = { kind: "problem", at: 1, data: { text: "The key was refused." } };
    const failed: LabEvent = { kind: "ended", at: 1, data: { state: "failed" } };
    expect(verdictOf(after([problem, failed]))).toEqual({
      headline: "This test couldn't run",
      detail: "The key was refused.",
    });
  });

  it("doubts the marks only when the marker failed its own test", () => {
    expect(markerDoubt({ given: 4, got_right: 4, mistakes: [] })).toBe("");
    expect(markerDoubt({ given: 4, got_right: 3, mistakes: [] })).toContain("1 of the 4 answers");
  });
});

describe("the clock", () => {
  it("ends at the test's end, and leaves room ahead of now while it runs", () => {
    expect(scaleFor(100, false).span).toBe(100);
    expect(scaleFor(100, true).span).toBeGreaterThan(100);
    expect(scaleFor(100, false).ticks).toEqual([15, 30, 45, 60, 75, 90]);
    expect(placed(scaleFor(100, false), 25, 75)).toEqual({ left: "25.000%", width: "50.000%" });
  });
});

describe("a quote in the answer", () => {
  it("is found across bold text, whatever its marks and citations", () => {
    const found = findQuote(["Today ", "68 of 34,140 calls", " failed."], "**68 of 34,140 calls** failed [1].");
    expect(found).toEqual({ from: { text: 1, offset: 0 }, to: { text: 2, offset: 7 } });
    expect(plainQuote("**68 of 34,140 calls** failed [1].")).toBe("68 of 34,140 calls failed.");
  });

  it("isn't found when the answer doesn't say it", () => {
    expect(findQuote(["50 calls failed"], "68 calls failed")).toBeNull();
    expect(findQuote(["50 calls failed"], "**")).toBeNull();
  });
});

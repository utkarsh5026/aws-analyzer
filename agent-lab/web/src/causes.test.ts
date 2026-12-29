import { describe, expect, it } from "vitest";
import type { Cause, Mark, PointVerdict, Slip } from "./api";
import { blameLine, byCause, factGroups, mainCause, piecesOf } from "./causes";
import { EMPTY_TEST, type Item, type Test } from "./test";

const slip = (cause: Cause): Slip => ({
  cause,
  why: "",
  point: 1,
  claim: 0,
  truth: [],
  said: [],
  truth_at: [],
  said_at: [],
  elsewhere: null,
});

function item(number: number, verdict: PointVerdict | null, ...causes: Cause[]): Item {
  const mark: Mark | null = verdict && {
    verdict: verdict === "stated" ? "right" : "wrong",
    why: "",
    points: [{ verdict, quote: "" }],
    wrong_claims: [],
  };
  const points = [{ says: "50 calls failed.", facts: ["etl.calls"] }];
  const question = { number, kind: "look_up", about: "etl", text: "?", points };
  const moments = { writtenAt: 0, askedAt: 0, answeredAt: 0, markedAt: 0 };
  return { question, ...moments, steps: [], answer: null, mark, slips: causes.map(slip) };
}

describe("why answers went wrong", () => {
  it("counts an answer once, under the cause that says the most", () => {
    const items = [item(1, "wrong", "left_out", "made_up"), item(2, "missing", "left_out"), item(3, "stated")];
    expect(items.map(mainCause)).toEqual(["made_up", "left_out", null]);
    expect(
      byCause([...items, item(4, "missing", "left_out")]).map(({ cause, items: of }) => [cause, of.length]),
    ).toEqual([
      ["left_out", 2],
      ["made_up", 1],
    ]);
  });

  it("says whose doing it is", () => {
    const [made, misread, tool] = [
      item(1, "wrong", "made_up"),
      item(2, "wrong", "misread"),
      item(3, "wrong", "disagree"),
    ];
    expect(blameLine([])).toBe("");
    expect(blameLine([tool])).toBe("The one that isn't right is down to the tools.");
    expect(blameLine([made, misread])).toBe("Both that aren't right are the model's doing.");
    expect(blameLine([made, misread, tool])).toBe(
      "Of 3 answers that aren't right, 2 are the model's doing and 1 is down to the tools.",
    );
  });
});

describe("the facts", () => {
  const facts = [
    { key: "etl.calls", about: "etl", says: "50 calls failed." },
    { key: "etl.memory", about: "etl", says: "It has 1,024 MB." },
  ];
  const sheet = { place: "", names: 1, looked_at: [], problems: [], facts };
  const test: Test = { ...EMPTY_TEST, sheet, items: [item(1, "wrong"), item(2, null)], moved: { "etl.calls": "51." } };

  it("say which questions rest on them and how those went", () => {
    const [group] = factGroups(test, true);
    expect(group?.lines).toHaveLength(1);
    expect(group?.lines[0]).toMatchObject({
      now: "51.",
      uses: [
        { number: 1, tone: "wrong" },
        { number: 2, tone: null },
      ],
    });
    expect(factGroups(test, false)[0]?.lines).toHaveLength(2);
  });
});

describe("a value in a text", () => {
  const values = (text: string, ...wanted: string[]) =>
    piecesOf(text, wanted).flatMap((piece) => (piece.isValue ? [piece.text] : []));

  it("is found whole, however it's spaced", () => {
    expect(values("50 of 1,673 calls failed (3.0%).", "50", "1,673", "3.0%")).toEqual(["50", "1,673", "3.0%"]);
    expect(values("It took 44.4s.", "44.4 s")).toEqual(["44.4s"]);
    expect(values("150 of 50,000 on etl-50", "50")).toEqual([]);
  });
});

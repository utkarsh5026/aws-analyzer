import { describe, expect, it } from "vitest";
import { lineParts } from "./logText";

const REQUEST = "4205d52d-81b5-5bbb-9567-7345e96dbabf";
const ids = (text: string) =>
  lineParts(text)
    .filter((part) => part.isId)
    .map((part) => part.text);

describe("lineParts", () => {
  it("finds the IDs worth following", () => {
    expect(ids(`charge accepted for request ${REQUEST}`)).toEqual([REQUEST]);
    expect(ids(`request_id=${REQUEST}, trace 1-5759e988-bd862e3fe1be46a994272793.`)).toEqual([
      REQUEST,
      "1-5759e988-bd862e3fe1be46a994272793",
    ]);
  });

  it("leaves dates, sizes, words and short codes alone", () => {
    expect(ids("wrote 20261225081402 rows, 3f2a, facade, deadbeefdead, 2026-12-25")).toEqual([]);
  });

  it("marks the words searched for, in any case, and written as they are", () => {
    expect(lineParts("Order placed (ok)", ["(OK)", "order"])).toEqual([
      { text: "Order", isMarked: true, isId: false },
      { text: " placed ", isMarked: false, isId: false },
      { text: "(ok)", isMarked: true, isId: false },
    ]);
  });

  it("marks a word that begins before an ID and ends inside it", () => {
    expect(lineParts(`for ${REQUEST}`, ["for 4205d52d"])).toEqual([
      { text: "for ", isMarked: true, isId: false },
      { text: "4205d52d", isMarked: true, isId: true },
      { text: REQUEST.slice(8), isMarked: false, isId: true },
    ]);
  });

  it("never loses a character", () => {
    const text = `${REQUEST} GET /a ${REQUEST}`;
    const parts = lineParts(text, ["get", "a"]);
    expect(parts.map((part) => part.text).join("")).toBe(text);
    expect(lineParts("")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { bestMatch, markedName, matchingFields } from "./fieldMatch";

const field = (name: string, isKey = false) => ({ name, isKey, example: "" });
const FIELDS = [field("total"), field("created", true), field("Status", true), field("note")];
const names = (typed: string) => matchingFields(FIELDS, typed).map((each) => each.name);

describe("a field picker's list", () => {
  it("lists a key's fields first, and all of them with nothing typed", () => {
    expect(names("")).toEqual(["created", "Status", "total", "note"]);
  });

  it("finds what's typed anywhere in a name, in any case", () => {
    expect(names("STAT")).toEqual(["Status"]);
    expect(names("t")).toEqual(["created", "Status", "total", "note"]);
    expect(names("email")).toEqual([]);
  });

  it("lights the field itself, else one that starts with what's typed", () => {
    expect(bestMatch(["claim_id", "id"], "id")).toBe(1);
    expect(bestMatch(["created", "total"], "to")).toBe(1);
    expect(bestMatch(["created", "total"], "ted")).toBe(0);
    expect(bestMatch(["created"], "email")).toBe(-1);
    expect(bestMatch(["created"], " ")).toBe(-1);
  });

  it("marks what matches", () => {
    expect(markedName("Status", "at")).toEqual(["St", "at", "us"]);
    expect(markedName("Status", "")).toEqual(["Status", "", ""]);
  });
});

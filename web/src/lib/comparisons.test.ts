import { describe, expect, it } from "vitest";
import {
  ASK_COMPARISONS,
  comparisonReads,
  FILTER_COMPARISONS,
  ITEM_GROUP,
  KEY_GROUP,
  SORT_COMPARISONS,
} from "./comparisons";
import type { MenuGroup } from "./menu";
import { FILTER_OPERATORS, SORT_OPERATORS } from "./tablePage";

const valuesOf = (groups: MenuGroup[]) => groups.flatMap((group) => group.options.map((each) => each.value)).sort();
const groupOf = (title: string) => ASK_COMPARISONS.filter((group) => group.title === title);

describe("the comparison menus", () => {
  it("offer every comparison the server takes, once", () => {
    const all = Object.keys(FILTER_OPERATORS).sort();
    expect(valuesOf(ASK_COMPARISONS)).toEqual(all);
    expect(valuesOf(FILTER_COMPARISONS)).toEqual(all);
    expect(valuesOf(SORT_COMPARISONS)).toEqual(Object.keys(SORT_OPERATORS).sort());
  });

  it("put under a key only what a key condition can say", () => {
    expect(valuesOf(groupOf(KEY_GROUP))).toEqual(Object.keys(SORT_OPERATORS).sort());
  });

  it("say what each comparison reads", () => {
    expect(comparisonReads("=")).toContain("is a partition key");
    expect(comparisonReads("begins_with")).toContain("sort key");
    for (const op of valuesOf(groupOf(ITEM_GROUP))) expect(comparisonReads(op)).toContain("No key can answer this");
  });
});

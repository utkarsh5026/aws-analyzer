import { describe, expect, it } from "vitest";
import type { AgeRow } from "../api/s3space";
import {
  ageBars,
  allowed,
  bestRule,
  classMenu,
  classOptions,
  paysBackIn,
  ruleEffect,
  ruleOf,
  ruleOptions,
} from "./lifecycleRule";
import tried from "./lifecycleRule.cases.json";

const rows = tried.rows as AgeRow[];
const { rates } = tried;

describe("a lifecycle rule on a folder's ages", () => {
  it.each(tried.cases)("adds up to what the server's sums say, for $rule", (each) => {
    const effect = ruleEffect(rows, each.rule, rates);
    expect([effect.moved.files, effect.deleted.files, effect.tooSmall.files]).toEqual([
      each.moved,
      each.deleted,
      each.tooSmall,
    ]);
    expect(effect.before).toBeCloseTo(each.before, 5);
    expect(effect.after).toBeCloseTo(each.after, 5);
    expect(effect.once).toBeCloseTo(each.once, 5);
  });

  it("is kept to what S3 takes", () => {
    expect(allowed({ moveAfter: 5, to: "STANDARD_IA", deleteAfter: 20 })).toEqual({
      moveAfter: 30,
      to: "STANDARD_IA",
      deleteAfter: 31,
    });
    expect(allowed({ moveAfter: 5, to: "GLACIER_IR", deleteAfter: null }).moveAfter).toBe(5);
  });

  it("starts from the one that saves most, and ranks the other classes", () => {
    const best = bestRule(rows, rates);
    const [first, ...others] = classOptions(rows, best, rates);
    expect(ruleEffect(rows, best, rates).before).toBeGreaterThan(ruleEffect(rows, best, rates).after);
    expect(others.every((other) => (first?.saving ?? 0) >= other.saving)).toBe(true);
    expect(bestRule([], rates)).toEqual({ moveAfter: 30, to: "STANDARD_IA", deleteAfter: null });
  });

  it("offers each class with its price and catch, by whether a file can be read at once", () => {
    const [atOnce, archived] = classMenu(rates);
    expect(atOnce?.options.map((each) => each.value)).toEqual([
      "STANDARD_IA",
      "INTELLIGENT_TIERING",
      "ONEZONE_IA",
      "GLACIER_IR",
    ]);
    expect(archived?.options.map((each) => each.note)).toEqual(["Back in minutes to hours", "Back in 12 to 48 hours"]);
    expect(atOnce?.options[0]).toMatchObject({ words: "Standard-IA", sign: "$0.0125" });
  });

  it("pays back in months, or never", () => {
    const none = { files: 0, size: 0 };
    const effect = { moved: none, deleted: none, tooSmall: none, before: 10, after: 8, once: 1 };
    expect(paysBackIn(effect)).toBe(0.5);
    expect(paysBackIn({ ...effect, after: 11 })).toBeNull();
  });

  it("splits every byte into bars by what happens to it", () => {
    const bars = ageBars(rows, { moveAfter: 60, to: "GLACIER_IR", deleteAfter: 365 }, rates);
    const total = rows.reduce((sum, row) => sum + row[4], 0);
    expect(bars.reduce((sum, bar) => sum + bar.kept + bar.moved + bar.deleted, 0)).toBe(total);
    expect(bars.filter((bar) => bar.from >= 365).every((bar) => bar.deleted === bar.size)).toBe(true);
  });

  it("goes into the address and back", () => {
    const rule = { moveAfter: 60, to: "GLACIER_IR", deleteAfter: 365 };
    expect(ruleOf(ruleOptions(rule))).toEqual(rule);
    expect(ruleOf({ move_after: "x" })).toBeNull();
    expect(ruleOf({ delete_after: "10" })).toEqual({ moveAfter: null, to: "STANDARD_IA", deleteAfter: 10 });
  });
});

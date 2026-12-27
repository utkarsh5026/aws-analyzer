import { describe, expect, it } from "vitest";
import { MOODS } from "./nim";
import { bendTo, FOREARM, handAt, LENS_UP, stanceOf, UPPER_ARM } from "./nimLimbs";

describe("bendTo", () => {
  it("puts the hand where it was asked to go, whichever way the elbow points", () => {
    const to = { out: 14, down: -20 };
    for (const elbow of ["out", "low"] as const) {
      const hand = handAt(bendTo(to, elbow));
      expect(hand.out).toBeCloseTo(to.out);
      expect(hand.down).toBeCloseTo(to.down);
    }
  });

  it("stretches the arm towards a point it can't reach", () => {
    const hand = handAt(bendTo({ out: 300, down: 0 }, "low"));
    expect(hand.out).toBeCloseTo(UPPER_ARM + FOREARM, 0);
    expect(hand.down).toBeCloseTo(0, 0);
  });

  it("bends the elbow the way it's told", () => {
    const to = { out: 5, down: 18 };
    expect(bendTo(to, "out").joint).toBeLessThan(0);
    expect(bendTo(to, "low").joint).toBeGreaterThan(0);
  });
});

describe("stanceOf", () => {
  it("gives every mood a pose that can be drawn", () => {
    for (const mood of MOODS) {
      const { arm, lensArm, legs } = stanceOf(mood);
      const angles = [arm, lensArm, ...legs].flatMap(({ root, joint }) => [root, joint]);
      expect(angles.every(Number.isFinite), mood).toBe(true);
    }
  });

  it("raises the free arm of a petted Nim and leaves the glass where it was", () => {
    expect(handAt(stanceOf("", true).arm).down).toBeLessThan(0);
    expect(stanceOf("", true).lensArm).toBe(LENS_UP);
  });
});

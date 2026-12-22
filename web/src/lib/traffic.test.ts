import { describe, expect, it } from "vitest";
import { cappedFlows, coursesOf, dotsFor, type Flow, pointOn, wirePath } from "./traffic";

const CURVE = { startX: 0, startY: 10, endX: 200, endY: 50 };

function flow(more: Partial<Flow> = {}): Flow {
  return { key: "a>b", curve: CURVE, dots: 2, refused: 0, ...more };
}

describe("dotsFor", () => {
  it("is none for nothing, one for a trickle and the most for the busiest", () => {
    expect([dotsFor(0, 100), dotsFor(null, 100), dotsFor(1, 10_000), dotsFor(100, 100)]).toEqual([0, 0, 1, 4]);
  });
});

describe("a wire", () => {
  it("is the curve its dots go along", () => {
    expect(wirePath(CURVE)).toBe("M0 10C100 10 100 50 200 50");
    expect([pointOn(CURVE, 0), pointOn(CURVE, 0.5), pointOn(CURVE, 1)]).toEqual([
      [0, 10],
      [100, 30],
      [200, 50],
    ]);
  });
});

describe("coursesOf", () => {
  it("spreads its dots and takes each to the end", () => {
    const [first, second] = coursesOf(flow());
    expect(first?.delay).toBe(0);
    expect(second?.delay).toBe((first?.duration ?? 0) / 2);
    expect(first?.keyframes.at(-1)).toMatchObject({ translate: "200.0px 50.0px", opacity: 0, offset: 1 });
  });

  it("starts a later leg once the first dots are there", () => {
    const [later] = coursesOf(flow({ leg: 1 }));
    expect(later?.delay).toBe(later?.duration);
  });

  it("turns a refused one back before the wire's end, its steps in order", () => {
    const refused = coursesOf(flow({ refused: 1, stopsBefore: 30 })).at(-1);
    expect(refused?.isRefused).toBe(true);
    const furthest = Math.max(...(refused?.keyframes ?? []).map((each) => Number.parseFloat(each.translate)));
    expect(furthest).toBeCloseTo(171, 0);
    const offsets = refused?.keyframes.map((each) => each.offset) ?? [];
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
  });
});

describe("cappedFlows", () => {
  it("drops the empty ones and thins the busiest first, keeping one on each", () => {
    const flows = [flow({ key: "a", dots: 4 }), flow({ key: "b", dots: 1 }), flow({ key: "c", dots: 0 })];
    expect(cappedFlows(flows, 3).map((each) => [each.key, each.dots])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });

  it("never goes past the most, however many wires there are", () => {
    const flows = Array.from({ length: 60 }, (_, index) => flow({ key: String(index) }));
    expect(cappedFlows(flows, 28)).toHaveLength(28);
  });
});

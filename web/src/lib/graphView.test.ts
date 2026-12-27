import { describe, expect, it } from "vitest";
import {
  clampZoom,
  FULL_FIT_ZOOM,
  fitted,
  fitZoom,
  isDrag,
  keptInSight,
  LEAST_ZOOM,
  MOST_ZOOM,
  wheelFactor,
  zoomedAt,
} from "./graphView";

const GRAPH = { width: 800, height: 400 };
const FRAME = { width: 1000, height: 600 };

describe("fitting a graph", () => {
  it("shows all of it, never past life size unless it's told it may", () => {
    expect(fitZoom(GRAPH, { width: 2000, height: 2000 })).toBe(1);
    expect(fitZoom(GRAPH, { width: 424, height: 424 })).toBe(0.5);
    expect(fitZoom(GRAPH, { width: 0, height: 0 })).toBe(1);
    expect(fitZoom(GRAPH, { width: 4000, height: 4000 }, FULL_FIT_ZOOM)).toBe(FULL_FIT_ZOOM);
  });

  it("puts it in the middle", () => {
    expect(fitted(GRAPH, FRAME)).toEqual({ zoom: 1, x: 100, y: 100 });
  });

  it("starts below the controls in a narrow frame", () => {
    const tall = { width: 200, height: 900 };
    const { zoom, y } = fitted(tall, { width: 350, height: 600 });
    expect(y).toBeGreaterThanOrEqual(44);
    expect(y + tall.height * zoom).toBeLessThanOrEqual(600);
  });

  it("keeps the zoom in its limits", () => {
    expect(clampZoom(100)).toBe(MOST_ZOOM);
    expect(clampZoom(0)).toBe(LEAST_ZOOM);
  });
});

describe("zooming", () => {
  it("leaves what's under the pointer where it is", () => {
    const before = { zoom: 1, x: 40, y: 20 };
    const point = { x: 300, y: 200 };
    const after = zoomedAt(before, 2, point);
    expect(after.zoom).toBe(2);
    expect((point.x - after.x) / after.zoom).toBeCloseTo((point.x - before.x) / before.zoom);
    expect((point.y - after.y) / after.zoom).toBeCloseTo((point.y - before.y) / before.zoom);
  });

  it("doesn't move a graph that can't be zoomed further", () => {
    const most = { zoom: MOST_ZOOM, x: 5, y: 6 };
    expect(zoomedAt(most, 2, { x: 300, y: 200 })).toEqual(most);
  });

  it("goes in and out by the same amount, and gently for a trackpad", () => {
    expect(wheelFactor(-100, false)).toBeGreaterThan(1.2);
    expect(wheelFactor(-100, false) * wheelFactor(100, false)).toBeCloseTo(1);
    expect(wheelFactor(-4, false)).toBeLessThan(1.03);
    expect(wheelFactor(3, true)).toBeCloseTo(wheelFactor(48, false));
  });
});

describe("dragging", () => {
  it("keeps a part of the graph in sight on every side", () => {
    expect(keptInSight({ zoom: 1, x: 5000, y: 5000 }, GRAPH, FRAME)).toEqual({ zoom: 1, x: 920, y: 520 });
    expect(keptInSight({ zoom: 1, x: -5000, y: -5000 }, GRAPH, FRAME)).toEqual({ zoom: 1, x: -720, y: -320 });
    const inside = { zoom: 1, x: 100, y: 100 };
    expect(keptInSight(inside, GRAPH, FRAME)).toEqual(inside);
  });

  it("is a click until the pointer has moved", () => {
    expect(isDrag({ x: 10, y: 10 }, { x: 12, y: 11 })).toBe(false);
    expect(isDrag({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
  });
});

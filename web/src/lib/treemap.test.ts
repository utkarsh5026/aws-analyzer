import { describe, expect, it } from "vitest";
import { foldParts, squarify } from "./treemap";

const part = (label: string, value: number) => ({ label, value, target: "" });

describe("the treemap", () => {
  it("fills the box, each tile's area its share", () => {
    const tiles = squarify(
      [part("a", 6), part("b", 6), part("c", 4), part("d", 3), part("e", 2), part("f", 2), part("g", 1)],
      1.5,
    );
    const area = tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0);
    expect(area).toBeCloseTo(1, 6);
    for (const tile of tiles) {
      expect(tile.width * tile.height).toBeCloseTo(tile.share, 6);
      expect(tile.x + tile.width).toBeLessThanOrEqual(1 + 1e-9);
      expect(tile.y + tile.height).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(tiles[0]?.label).toBe("a");
    expect(tiles.map((tile) => tile.share).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it("leaves out empty parts, and has nothing to draw for nothing", () => {
    expect(squarify([part("a", 0)])).toEqual([]);
    expect(squarify([part("a", 5), part("b", 0)]).map((tile) => tile.label)).toEqual(["a"]);
  });

  it("folds the smallest parts into one", () => {
    const folded = foldParts([part("a", 1), part("b", 9), part("c", 3), part("d", 2)], 3);
    expect(folded).toEqual([part("b", 9), part("c", 3), { label: "2 others", value: 3, target: "" }]);
  });
});

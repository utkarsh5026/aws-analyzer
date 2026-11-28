/**
 * Parts of a whole as tiles in a rectangle, each tile's area its share (the squarified layout of Bruls, Huizing and
 * van Wijk: rows of tiles laid along the shorter side, a row closed when adding a tile would make its tiles less
 * square). Positions are fractions of the box, 0 to 1, so the page sizes it with CSS. Pure, so Vitest checks it.
 */

export interface Part {
  label: string;
  value: number;
  /** What a click on the tile opens, '' for none. */
  target: string;
}

export interface Tile extends Part {
  x: number;
  y: number;
  width: number;
  height: number;
  share: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function worstRatio(row: number[], side: number): number {
  const sum = row.reduce((total, value) => total + value, 0);
  const largest = Math.max(...row);
  const smallest = Math.min(...row);
  const sideSquared = side * side;
  return Math.max((sideSquared * largest) / (sum * sum), (sum * sum) / (sideSquared * smallest));
}

function placeRow(row: Part[], areas: number[], box: Box, scale: number, out: Tile[]): Box {
  const sum = areas.reduce((total, value) => total + value, 0);
  const isWide = box.width >= box.height;
  const thickness = isWide ? sum / box.height : sum / box.width;
  let along = 0;
  row.forEach((part, index) => {
    const length = (areas[index] ?? 0) / thickness;
    const tile = isWide
      ? { x: box.x, y: box.y + along, width: thickness, height: length }
      : { x: box.x + along, y: box.y, width: length, height: thickness };
    out.push({ ...part, ...tile, share: (areas[index] ?? 0) / scale });
    along += length;
  });
  if (isWide) return { x: box.x + thickness, y: box.y, width: box.width - thickness, height: box.height };
  return { x: box.x, y: box.y + thickness, width: box.width, height: box.height - thickness };
}

/**
 * The parts with a value above 0 as tiles filling a box `aspect` times as wide as it's high (biggest first), each
 * tile's x, y, width and height as fractions of the box.
 */
export function squarify(parts: Part[], aspect = 1): Tile[] {
  const shown = parts.filter((part) => part.value > 0).sort((a, b) => b.value - a.value);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  if (!total) return [];
  const scale = aspect;
  const areas = shown.map((part) => (part.value / total) * scale);
  const tiles: Tile[] = [];
  let box: Box = { x: 0, y: 0, width: aspect, height: 1 };
  let row: Part[] = [];
  let rowAreas: number[] = [];
  shown.forEach((part, index) => {
    const area = areas[index] ?? 0;
    const side = Math.min(box.width, box.height);
    const isBetter = !row.length || worstRatio([...rowAreas, area], side) <= worstRatio(rowAreas, side);
    if (!isBetter) {
      box = placeRow(row, rowAreas, box, scale, tiles);
      row = [];
      rowAreas = [];
    }
    row.push(part);
    rowAreas.push(area);
  });
  if (row.length) placeRow(row, rowAreas, box, scale, tiles);
  return tiles.map((tile) => ({ ...tile, x: tile.x / aspect, width: tile.width / aspect }));
}

/** The `most` largest parts, the rest added up into one 'N others' part (opening nothing). */
export function foldParts(parts: Part[], most: number): Part[] {
  const sorted = [...parts].sort((a, b) => b.value - a.value);
  if (sorted.length <= most) return sorted;
  const kept = sorted.slice(0, most - 1);
  const rest = sorted.slice(most - 1);
  const restValue = rest.reduce((sum, part) => sum + part.value, 0);
  return [...kept, { label: `${rest.length.toLocaleString("en-US")} others`, value: restValue, target: "" }];
}

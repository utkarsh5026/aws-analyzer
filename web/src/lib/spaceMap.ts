/**
 * The map of a folder two levels down: a block per subfolder, its own subfolders as tiles inside it, sized by bytes,
 * dollars or files and coloured by how old, in which storage class or of what type they are. Pure, so Vitest checks it.
 */

import type { MapPart } from "../api/s3space";
import { ageWords } from "./ageScale";
import { type FileKind, kindOfType, kindWords } from "./fileKinds";
import { classTone, classWords } from "./ranked";
import { squarify } from "./treemap";

export type Measure = "size" | "cost" | "files";
export type Lens = "age" | "class" | "type";

export interface InnerTile {
  part: MapPart;
  label: string;
  value: number;
  /** Its place in its block, as fractions of the block. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Block {
  outer: string;
  label: string;
  value: number;
  share: number;
  files: number;
  size: number;
  cost: number;
  x: number;
  y: number;
  width: number;
  height: number;
  tiles: InnerTile[];
}

export interface LensColour {
  key: string;
  words: string;
  colour: string;
}

const HERE = "files right here";
const MOST_BLOCKS = 40;

const AGE_BANDS: { upTo: number; key: string; words: string; strength: number }[] = [
  { upTo: 30, key: "month", words: "changed this month", strength: 9 },
  { upTo: 90, key: "quarter", words: "1 to 3 months ago", strength: 22 },
  { upTo: 365, key: "year", words: "3 to 12 months ago", strength: 37 },
  { upTo: Number.POSITIVE_INFINITY, key: "older", words: "over a year ago", strength: 56 },
];

const CLASS_COLOURS: Record<string, string> = {
  standard: "var(--accent)",
  infrequent: "var(--ft-data)",
  tiering: "var(--ft-image)",
  archive: "var(--ft-table)",
  other: "var(--ft-text)",
};

const KIND_COLOURS: Partial<Record<FileKind, string>> = {
  table: "var(--ft-table)",
  sheet: "var(--ft-sheet)",
  data: "var(--ft-data)",
  image: "var(--ft-image)",
  audio: "var(--ft-media)",
  video: "var(--ft-media)",
  archive: "var(--ft-array)",
  model: "var(--ft-model)",
  array: "var(--ft-array)",
  pdf: "var(--ft-pdf)",
  document: "var(--ft-document)",
};
const PLAIN = "var(--ft-text)";

function amountOf(part: MapPart, measure: Measure): number {
  return measure === "size" ? part.size : measure === "cost" ? part.cost_month : part.files;
}

/** How a tile is coloured through a lens, and what its colour says; `strength` is how much of the colour, in percent. */
export function lensOf(part: MapPart, lens: Lens): LensColour & { strength: number } {
  if (lens === "age") {
    const band = AGE_BANDS.find((each) => part.average_days < each.upTo) ?? AGE_BANDS[AGE_BANDS.length - 1];
    return {
      key: band?.key ?? "",
      words: band?.words ?? "",
      colour: "var(--accent)",
      strength: band?.strength ?? 0,
    };
  }
  if (lens === "class") {
    const tone = classTone(part.storage_class);
    return {
      key: part.storage_class,
      words: classWords(part.storage_class),
      colour: CLASS_COLOURS[tone] ?? PLAIN,
      strength: 30,
    };
  }
  const kind = kindOfType(part.type.split(".")[0] ?? "");
  return { key: kind, words: kindWords(kind), colour: KIND_COLOURS[kind] ?? PLAIN, strength: 30 };
}

/** A lens's colour mixed into the page's surface, for a tile's background. */
export function washed(colour: string, strength: number): string {
  return `color-mix(in srgb, ${colour} ${strength}%, var(--surface))`;
}

/** What each colour on the map means, with the share of the whole it covers, the largest first (ages in order). */
export function legendOf(
  parts: MapPart[],
  lens: Lens,
  measure: Measure,
): (LensColour & { strength: number; share: number })[] {
  const total = parts.reduce((sum, part) => sum + amountOf(part, measure), 0) || 1;
  const found = new Map<string, LensColour & { strength: number; share: number }>();
  for (const part of parts) {
    const seen = lensOf(part, lens);
    const entry = found.get(seen.key) ?? { ...seen, share: 0 };
    entry.share += amountOf(part, measure) / total;
    found.set(seen.key, entry);
  }
  const entries = [...found.values()];
  if (lens === "age") return entries.sort((a, b) => a.strength - b.strength);
  return entries.sort((a, b) => b.share - a.share);
}

/**
 * The map's blocks in a box `width` by `height` pixels, with their tiles; `inset` pixels at a block's top hold its
 * name.
 */
export function blocksOf(parts: MapPart[], measure: Measure, width: number, height: number, inset: number): Block[] {
  if (!width || !height) return [];
  const byOuter = new Map<string, MapPart[]>();
  for (const part of parts) byOuter.set(part.outer, [...(byOuter.get(part.outer) ?? []), part]);
  const ranked = [...byOuter.entries()]
    .map(([outer, inside]) => ({
      outer,
      inside,
      value: inside.reduce((sum, part) => sum + amountOf(part, measure), 0),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, MOST_BLOCKS);
  const placed = squarify(
    ranked.map((each) => ({ label: each.outer || HERE, value: each.value, target: each.outer })),
    width / height,
  );
  return placed.map((place) => {
    const inside = byOuter.get(place.target) ?? [];
    const innerHeight = Math.max(1, place.height * height - inset);
    const tiles = squarify(
      inside.map((part, index) => ({
        label: part.inner || HERE,
        value: amountOf(part, measure),
        target: String(index),
      })),
      (place.width * width) / innerHeight,
    );
    return {
      ...place,
      outer: place.target,
      files: inside.reduce((sum, part) => sum + part.files, 0),
      size: inside.reduce((sum, part) => sum + part.size, 0),
      cost: inside.reduce((sum, part) => sum + part.cost_month, 0),
      tiles: tiles.flatMap((tile) => {
        const part = inside[Number(tile.target)];
        return part ? [{ ...tile, part }] : [];
      }),
    };
  });
}

/** 'last changed 6 weeks ago on average, mostly Standard', what a tile says when it's pointed at. */
export function placeWords(part: MapPart): string {
  const age = part.average_days < 1 ? "changed today" : `changed ${ageWords(part.average_days)} ago on average`;
  return `${age}, mostly ${classWords(part.storage_class)}`;
}

/** The bytes of a folder by when they last changed, as heights 0 to 1, the empty months between kept. */
export function monthsFilled(
  months: { month: string; files: number; size: number }[],
  most: number,
): { month: string; files: number; size: number }[] {
  const [first] = months;
  const last = months.at(-1);
  if (!first || !last) return [];
  const found = new Map(months.map((each) => [each.month, each]));
  const filled: { month: string; files: number; size: number }[] = [];
  for (let at = monthNumber(last.month); at >= monthNumber(first.month) && filled.length < most; at -= 1) {
    const month = monthName(at);
    filled.unshift(found.get(month) ?? { month, files: 0, size: 0 });
  }
  return filled;
}

function monthNumber(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
}

function monthName(at: number): string {
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
}

/**
 * Every bucket as tiles: how big each is drawn by what it stores, costs or counts, which ones CloudWatch has no size
 * for, and the worst thing S3's check says about each. Pure, so Vitest checks it.
 */

import type { SizedBucket } from "../api/s3looks";
import type { Attention } from "../api/types";
import { squarify } from "./treemap";

export type BucketMeasure = "size" | "cost_month" | "files";

export interface BucketTile {
  bucket: SizedBucket;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Of all the buckets', 0 to 1. */
  share: number;
}

/** A tile per bucket with something in it, the largest first; places and sizes 0 to 1. */
export function bucketTiles(buckets: SizedBucket[], by: BucketMeasure, aspect: number): BucketTile[] {
  const named = new Map(buckets.map((bucket) => [bucket.name, bucket]));
  const parts = buckets
    .map((bucket) => ({ label: bucket.name, value: bucket[by] ?? 0, target: "" }))
    .filter((part) => part.value > 0)
    .sort((a, b) => b.value - a.value);
  return squarify(parts, aspect).flatMap((tile) => {
    const bucket = named.get(tile.label);
    const { x, y, width, height, share } = tile;
    return bucket ? [{ bucket, x, y, width, height, share }] : [];
  });
}

/** The buckets CloudWatch has no size for yet. */
export function notSized(buckets: SizedBucket[]): SizedBucket[] {
  return buckets.filter((bucket) => bucket.size === null);
}

/** The worst level of what the check says about each bucket: 'bad' over 'warn'; notes aren't trouble. */
export function troubleOf(attention: Attention | undefined): Map<string, "bad" | "warn"> {
  const worst = new Map<string, "bad" | "warn">();
  for (const concern of attention?.concerns ?? []) {
    if (concern.level !== "bad" && concern.level !== "warn") continue;
    for (const target of concern.targets) {
      if (concern.level === "bad" || !worst.has(target.name)) worst.set(target.name, concern.level);
    }
  }
  return worst;
}

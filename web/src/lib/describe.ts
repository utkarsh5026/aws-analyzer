/**
 * The pure side of S3's plain-English search: the example sentences, where a described search looks from the folder
 * on screen, the list's order for it, and the ranking's page. Vitest checks it.
 */

import type { DescribedOrder, DescribedPlace, DescribedSearch } from "../api/s3describe";
import type { Scope, ScopeChoice, SortColumn } from "./folder";
import { routeFor } from "./route";

export const EXAMPLES = [
  "big csv files nobody has touched in a month, anywhere in the bucket",
  "logs still in standard storage, not the tmp ones",
  "everything changed this week, newest first",
  "folders with a file changed in the last 4 hours",
];

const ORDERS: Record<Exclude<DescribedOrder, "">, { column: SortColumn; descending: boolean }> = {
  largest: { column: "size", descending: true },
  smallest: { column: "size", descending: false },
  newest: { column: "modified", descending: true },
  oldest: { column: "modified", descending: false },
};

/**
 * Where to look, of the places this folder offers. At a bucket's top, 'below' it is the whole bucket; with subfolders
 * listed (`deep`), the list on screen already holds what's below.
 */
export function scopeFor(where: DescribedPlace, choices: ScopeChoice[], deep: boolean): Scope {
  const offered = choices.map((choice) => choice.scope);
  if (offered.includes(where)) return where;
  return where === "below" && !deep && offered.includes("bucket") ? "bucket" : "here";
}

/** The list's order for a described search, or null to leave it as it is. */
export function orderFor(sort: DescribedOrder): { column: SortColumn; descending: boolean } | null {
  return sort ? ORDERS[sort] : null;
}

/** The page ranking the files of the folder on screen, or of its whole bucket. */
export function rankingRoute(described: DescribedSearch, uri: string): string {
  const bucket = /^s3:\/\/[^/]+\//.exec(uri)?.[0] ?? uri;
  return routeFor("s3", described.ranking, { uri: described.where === "bucket" ? bucket : uri, run: "1" });
}

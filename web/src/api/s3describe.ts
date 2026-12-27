/** S3's search in plain English (server/s3_describe.py): the words sent, and the search the agent's model wrote. */

import { api } from "./client";
import type { RankingName } from "./s3ranked";

export type DescribedPlace = "here" | "below" | "bucket";
export type DescribedOrder = "" | "largest" | "smallest" | "newest" | "oldest";

export interface DescribedSearch {
  /** In the browser's own search language; '' when there's nothing to search for. */
  search: string;
  where: DescribedPlace;
  sort: DescribedOrder;
  /** How each vague word was read: 'big' as 'over 1 GB'. */
  readings: { words: string; means: string }[];
  /** What was asked for that a search can't do. */
  left_out: string;
  /** The ranking that answers it, when it's only an order. */
  ranking: "" | RankingName;
}

export function describeSearch(words: string): Promise<DescribedSearch> {
  return api<DescribedSearch>("api/s3/describe", { words });
}

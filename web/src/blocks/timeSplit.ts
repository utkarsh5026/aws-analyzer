/** Where a call's time went, worked out for its chart: each part in plain words, placed on the call's own axis. */

import type { TimeSplitBlock, TimeSplitPart } from "./apiGatewayTypes";
import { percentText } from "./s3Parts";

const PERCENT = 100;

const PART_WORDS: Record<string, string> = {
  authorizer: "The authorizer",
  integration: "The backend",
  "API Gateway": "API Gateway itself",
};

export interface TimeSplitRow {
  name: string;
  text: string;
  share: string;
  tone: string;
  /** Where its bar starts and how long it is, in percent of the call. */
  left: number;
  width: number;
}

function rowOf(part: TimeSplitPart, total: number): TimeSplitRow {
  const left = Math.min(PERCENT, (part.start_ms / total) * PERCENT);
  return {
    name: PART_WORDS[part.part] ?? part.part,
    text: part.text,
    share: percentText(part.ms / total),
    tone: part.tone,
    left,
    width: Math.min(PERCENT - left, (part.ms / total) * PERCENT),
  };
}

/** A call's parts as the chart's rows, in the order they happened; none when its time isn't known. */
export function timeSplitRows(block: TimeSplitBlock): TimeSplitRow[] {
  return block.total_ms > 0 ? block.parts.map((part) => rowOf(part, block.total_ms)) : [];
}

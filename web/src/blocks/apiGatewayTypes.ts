/** The API Gateway report block the page draws itself, as apigateway/blocks.py's JSON drawing sends it. */

import type { Part } from "./types";

/** One stretch of a call: who had it, for how long, when it began (from the call's start), and a tone when it's to blame. */
export interface TimeSplitPart {
  part: string;
  ms: number;
  text: string;
  start_ms: number;
  tone: string;
}

/** Where a call's time went, its parts in the order they happened. */
export interface TimeSplitBlock {
  kind: "time_split";
  title: string;
  total_ms: number;
  total_text: string;
  parts: TimeSplitPart[];
  notes: Part[][];
}

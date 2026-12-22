/**
 * Nim as a piece that goes somewhere: along a state machine's arrows (ui/stepfunctions/ReplayGraph.tsx), or out to a
 * backend and back (ui/apigateway/CallTrip.tsx). Its place changes every frame, so its drawing is kept from one to
 * the next and drawn again only for another mood.
 */

import { useMemo } from "preact/hooks";
import type { Mood } from "../../lib/nim";
import { Nim } from "./Nim";

export function NimToken({ mood, size }: { mood: Mood; size: number }) {
  return useMemo(() => <Nim mood={mood} size={size} isSmall />, [mood, size]);
}

/**
 * How Nim, the page's mascot (ui/nim/Nim.tsx), feels about what the page has to say: its weather for an error, read
 * from the error's own words, and for what a service's check found. Pure, so every case is tested here.
 */

import type { Attention } from "../api/types";
import { worstLevel } from "./attention";

/** Nim's moods, each a weather of its own; '' is a calm cloud going about its business. */
export const MOODS = [
  "",
  "working",
  "thinking",
  "waiting",
  "asking",
  "napping",
  "cheering",
  "worried",
  "flopped",
  "puzzled",
  "empty",
  "locked",
  "offline",
] as const;

export type Mood = (typeof MOODS)[number];

/** What an error's words say went wrong, the first that fits: a server that's gone may mention anything else too. */
const TROUBLES: [RegExp, Mood][] = [
  [/failed to fetch|networkerror|load failed|could ?n.t connect|connection (was )?(lost|refused|closed)/i, "offline"],
  [/access ?denied|not authori[sz]ed|unauthori[sz]ed|forbidden|permission|credential|expired ?token/i, "locked"],
  [/throttl|too many requests|rate exceeded|timed? ?out|slow ?down/i, "waiting"],
  [/not ?found|no ?such|does ?n.t exist|there(.s| is| are) no\b|couldn.t find/i, "puzzled"],
];

/** Nim's mood for an error the page shows: locked out, cut off, held back, lost, or just a storm. */
export function moodOfError(message: string): Mood {
  return TROUBLES.find(([words]) => words.test(message))?.[1] ?? "flopped";
}

/** How far Nim's eyes move at most, in % of its size, and how far off a pointer turns them all the way, in pixels. */
const GAZE_MOST = 3.5;
const GAZE_FULL_AT = 260;

/** Where Nim's eyes go, in % of its size, for a pointer that many pixels right of it and below it. */
export function gazeTowards(right: number, below: number): { x: number; y: number } {
  const distance = Math.hypot(right, below);
  if (!distance) return { x: 0, y: 0 };
  const reach = (Math.min(distance, GAZE_FULL_AT) / GAZE_FULL_AT) * GAZE_MOST;
  return { x: (right / distance) * reach, y: (below / distance) * reach };
}

const TONE_MOODS: Record<string, Mood> = { bad: "flopped", warn: "worried", ok: "napping" };

/** Nim's mood for a verdict's tone: a storm, drizzle, asleep because nothing needs doing, or calm for one with none. */
export function moodOfTone(tone: string): Mood {
  return TONE_MOODS[tone] ?? "";
}

/** The weather over a service: what its check found, '' while it hasn't been checked. */
export function moodOfCheck(check: { attention: Attention | undefined; checking: boolean; error: string }): Mood {
  const { attention, checking, error } = check;
  if (checking) return "";
  if (error) return moodOfError(error);
  if (!attention) return "";
  if (attention.note) return moodOfError(attention.note);
  const worst = worstLevel(attention);
  if (worst === "bad") return "flopped";
  if (worst === "warn") return "worried";
  return worst ? "" : "napping";
}

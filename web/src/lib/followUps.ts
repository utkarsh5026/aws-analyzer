/**
 * The questions the agent offers to ask next, after its latest answer (the turn's follow_ups, written by the model and
 * kept by the server: none already asked). The page lists them under the answer as Ask next, and the empty box shows
 * the one picked in grey: Tab or → takes it, ↑ ↓ pick another, and typing anything hides it.
 */

import type { AgentTurn } from "../api/agent";

/** The latest answer's questions to ask next, or none while the agent works or when it's waiting for a choice. */
export function followUpsOf(turns: AgentTurn[], isBusy: boolean): string[] {
  const latest = turns.at(-1);
  if (!latest || isBusy || latest.waiting.length || latest.error) return [];
  return latest.follow_ups ?? [];
}

/** What a key pressed in the box does to the questions offered: takes the one picked, picks another, or nothing. */
export type FollowUpKey = { kind: "take" } | { kind: "move"; to: number } | null;

const TAKE_KEYS = new Set(["Tab", "ArrowRight"]);
const MOVE_BY: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/**
 * What `key` does while the box is empty and `count` questions are offered, `active` the one picked: Tab or → takes it,
 * ↓ and ↑ move round them. Nothing once something is typed (the keys then move the cursor), with a modifier held, or
 * with no question to take.
 */
export function followUpKey(
  key: string,
  {
    isEmpty,
    count,
    active,
    hasModifier = false,
  }: { isEmpty: boolean; count: number; active: number; hasModifier?: boolean },
): FollowUpKey {
  if (!isEmpty || !count || hasModifier) return null;
  if (TAKE_KEYS.has(key)) return { kind: "take" };
  const step = MOVE_BY[key];
  if (!step) return null;
  return { kind: "move", to: (active + step + count) % count };
}

/** The question picked, kept in range when fewer are offered than before. */
export function pickedFollowUp(questions: string[], active: number): string {
  if (!questions.length) return "";
  return questions[Math.min(Math.max(active, 0), questions.length - 1)] ?? "";
}

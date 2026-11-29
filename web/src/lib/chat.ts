/**
 * The Chat page's pure side: what it keeps in the browser between visits (the conversation, knowledge base and
 * model), which knowledge base and model it starts on, and the line of facts under each answer.
 */

import type { ChatTurn, KbChoice, ModelChoice } from "../api/chat";

/** What the page keeps between visits: the conversation's ID ('' for none yet), its knowledge base and model. */
export interface ChatPlace {
  chat: string;
  kb: string;
  model: string;
}

export const NO_PLACE: ChatPlace = { chat: "", kb: "", model: "" };
const PERCENT = 100;
const ACTIVE = "ACTIVE";

function textField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A kept place read back: anything that isn't one is no place. */
export function placeFromText(text: string | null): ChatPlace {
  if (!text) return NO_PLACE;
  try {
    const read = JSON.parse(text) as Record<string, unknown>;
    return { chat: textField(read.chat), kb: textField(read.kb), model: textField(read.model) };
  } catch {
    return NO_PLACE;
  }
}

/** The knowledge base to start on: the one kept when it's still there, else the first active one, else the first. */
export function startingKb(kbs: KbChoice[], kept: string): string {
  if (kbs.some((kb) => kb.id === kept)) return kept;
  return (kbs.find((kb) => kb.status === ACTIVE) ?? kbs[0])?.id ?? "";
}

/**
 * The model to start on: the one kept when it's still offered, else the default (named by its own ID or the profile
 * that serves it), else the first.
 */
export function startingModel(models: ModelChoice[], kept: string, fallback: string): string {
  if (kept && models.some((model) => model.id === kept)) return kept;
  const byDefault = models.find((model) => model.id === fallback || model.foundation === fallback);
  return byDefault?.id ?? models[0]?.id ?? fallback;
}

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

/** The facts under an answer: its model, how grounded it is, its sources, cost and time. */
export function turnFacts(turn: ChatTurn): string[] {
  const seconds = `${turn.seconds.toFixed(1)}s`;
  if (turn.retrieve_only) return [turn.kb.name, "search only", count(turn.sources, "passage"), seconds];
  const grounded = turn.grounded === null ? "" : `${Math.round(turn.grounded * PERCENT)}% grounded`;
  const facts = [turn.model, grounded, `${count(turn.cited, "source")} cited`, `≈ ${turn.cost}`, seconds];
  return facts.filter(Boolean);
}

/** Whether a key press in the question box sends it: Enter, not Shift+Enter and not while composing a character. */
export function isSendKey(event: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

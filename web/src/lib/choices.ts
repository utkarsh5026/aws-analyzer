/**
 * The Chat page's pickers as plain data: each knowledge base or model as a `Choice` (its name, its ID and what else
 * tells it apart), ranked against what's typed in the picker's search box by name or by ID, whole or in part, and the
 * line the arrow keys move to.
 */

import type { FileChoice, KbChoice, ModelChoice } from "../api/chat";
import { nameScore } from "./search";

const ACTIVE = "ACTIVE";
const ID_EXACT = 1000;
const ID_STARTS = 600;
const ID_CONTAINS = 250;
const IN_ABOUT = 10;

/** One line of a picker: what it picks, what it's called and what tells it apart from a similar one. */
export interface Choice {
  id: string;
  name: string;
  /** What else it is, after its ID: a model's provider and how it's called ('' for none). */
  about: string;
  /** A word that warns about it: a knowledge base that isn't active ('' when there's nothing to say). */
  note: string;
  /** Its description, shown when pointed at. */
  description: string;
}

/** The knowledge bases as lines: each with its ID, and its state when it isn't active. */
export function kbChoices(kbs: KbChoice[]): Choice[] {
  return kbs.map((kb) => ({
    id: kb.id,
    name: kb.name,
    about: "",
    note: kb.status === ACTIVE ? "" : kb.status.toLowerCase(),
    description: kb.description,
  }));
}

/** The models as lines: each with its ID (or inference profile), its provider and how it's called. */
export function modelChoices(models: ModelChoice[]): Choice[] {
  return models.map((model) => ({
    id: model.id,
    name: model.name,
    about: [model.provider, model.via].filter(Boolean).join(" · "),
    note: "",
    description: "",
  }));
}

const S3_FILE = /^s3:\/\/[^/]+\/.*[^/]$/;

/** The last part of a file's path: 's3://docs/policies/refunds.pdf' -> 'refunds.pdf'. */
export function fileName(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1) || uri;
}

function unlistedFile(uri: string): Choice {
  return { id: uri, name: fileName(uri), about: uri, note: "", description: "" };
}

/**
 * A knowledge base's files as lines: each with its folder and data source. A picked file that isn't listed (past the
 * list's limit, or gone since) comes first, so it can still be unticked.
 */
export function fileChoices(files: FileChoice[], picked: string[]): Choice[] {
  const listed = new Set(files.map((file) => file.uri));
  const lines = files.map((file) => ({
    id: file.uri,
    name: file.name,
    about: [file.folder, file.source].filter(Boolean).join(" · "),
    note: file.is_partial ? "partly indexed" : "",
    description: "",
  }));
  return [...picked.filter((uri) => !listed.has(uri)).map(unlistedFile), ...lines];
}

/** The files that match what's typed; a whole s3:// path that isn't listed is a line of its own, to pick anyway. */
export function rankFiles(choices: Choice[], query: string): Choice[] {
  const typed = query.trim();
  const isListed = choices.some((choice) => choice.id === typed);
  if (S3_FILE.test(typed) && !isListed) return [unlistedFile(typed)];
  return rankChoices(choices, query);
}

/** The picks with one file ticked, or unticked when it was picked. */
export function withFile(picked: string[], uri: string): string[] {
  return picked.includes(uri) ? picked.filter((each) => each !== uri) : [...picked, uri];
}

function idScore(id: string, word: string): number {
  const lower = id.toLowerCase();
  if (lower === word) return ID_EXACT;
  if (lower.startsWith(word)) return ID_STARTS;
  return lower.includes(word) ? ID_CONTAINS : 0;
}

/** How well a line matches one lowercase word, by name or ID, else by what it is: 0 when it doesn't. */
function wordScore(choice: Choice, word: string): number {
  const best = Math.max(nameScore(choice.name, word), idScore(choice.id, word));
  if (best) return best;
  const about = `${choice.about} ${choice.note} ${choice.description}`.toLowerCase();
  return about.includes(word) ? IN_ABOUT : 0;
}

/** How well a line matches every word typed: 0 when one of them doesn't match. */
export function choiceScore(choice: Choice, query: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const word of words) {
    const score = wordScore(choice, word);
    if (score === 0) return 0;
    total += score;
  }
  return total;
}

/** The lines that match what's typed, best first, then by name; with nothing typed, all of them as they came. */
export function rankChoices(choices: Choice[], query: string): Choice[] {
  if (!query.trim()) return choices;
  const scored = choices
    .map((choice) => ({ choice, score: choiceScore(choice, query) }))
    .filter((each) => each.score > 0);
  scored.sort((a, b) => b.score - a.score || a.choice.name.localeCompare(b.choice.name));
  return scored.map((each) => each.choice);
}

/** The line ↑ or ↓ moves to from `current`, round from the last to the first and back; -1 when there are none. */
export function stepTo(current: number, step: number, count: number): number {
  if (count === 0) return -1;
  if (current < 0) return step > 0 ? 0 : count - 1;
  return (current + step + count) % count;
}

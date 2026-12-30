/** A field picker's list as plain data: the fields that hold what's typed, which one Enter picks, and what to mark. */

import type { FieldChoice } from "./queryAdvisor";

/** The fields whose name holds what's typed, in any case, a key's first; all of them with nothing typed. */
export function matchingFields(fields: FieldChoice[], typed: string): FieldChoice[] {
  const word = typed.trim().toLowerCase();
  const found = fields.filter((field) => field.name.toLowerCase().includes(word));
  return [...found.filter((field) => field.isKey), ...found.filter((field) => !field.isKey)];
}

/** The name lit first for what's typed: the field itself, else one that starts with it, else the first; -1 for none. */
export function bestMatch(names: string[], typed: string): number {
  const word = typed.trim().toLowerCase();
  if (!word) return -1;
  const lower = names.map((name) => name.toLowerCase());
  const exact = names.indexOf(typed.trim());
  if (exact >= 0) return exact;
  const starting = lower.findIndex((name) => name.startsWith(word));
  return starting >= 0 ? starting : lower.findIndex((name) => name.includes(word));
}

/** A name cut around what's typed: before it, the part that matches and the rest. */
export function markedName(name: string, typed: string): [string, string, string] {
  const word = typed.trim().toLowerCase();
  const start = word ? name.toLowerCase().indexOf(word) : -1;
  if (start < 0) return [name, "", ""];
  const end = start + word.length;
  return [name.slice(0, start), name.slice(start, end), name.slice(end)];
}

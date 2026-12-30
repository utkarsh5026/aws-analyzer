/**
 * The Chat page's settings, pure: what a question is sent with, as the boxes hold it ({key: text}, or true / false
 * for a yes-or-no one; the server checks and converts each as set() does), kept between visits, and the settings a
 * search finds to add.
 */

import type { SettingField } from "../api/chat";
import { type MenuGroup, oneGroup, plainOption, withPicked } from "./menu";

/** A setting's value as its box holds it: text (the server converts it) or a yes-or-no. */
export type SettingValue = string | boolean;
export type SettingValues = Record<string, SettingValue>;

const MOST_FOUND = 8;
const JSON_INDENT = 2;

/** A value the server sent (a starting setting, a default) as its box shows it. */
export function boxValue(value: unknown, kind: SettingField["kind"]): SettingValue {
  if (kind === "boolean") return value === true;
  if (value === null || value === undefined) return "";
  if (kind === "list" && Array.isArray(value)) return value.map(String).join("\n");
  if (typeof value === "object") return JSON.stringify(value, null, JSON_INDENT);
  return String(value);
}

/** The value a newly added setting starts with: its default, else the first choice, else empty. */
export function startValue(field: SettingField): SettingValue {
  if (field.default !== null && field.default !== undefined) return boxValue(field.default, field.kind);
  if (field.kind === "boolean") return false;
  if (field.kind === "choice") return field.choices[0] ?? "";
  return "";
}

const WIDEST_SLIDER = 100;
const SLIDER_STEPS = 20;

/** How far a step of a number's slider goes; null when its range is open or too wide for a slider to land on a value. */
export function sliderStep(field: SettingField): number | null {
  if (field.low === null || field.high === null) return null;
  const range = field.high - field.low;
  if (range <= 0 || range > WIDEST_SLIDER) return null;
  return field.kind === "integer" ? 1 : range / SLIDER_STEPS;
}

/** The settings a conversation starts with, as boxes hold them. */
export function startingValues(starting: Record<string, unknown>, fields: SettingField[]): SettingValues {
  const values: SettingValues = {};
  for (const field of fields) {
    if (field.key in starting) values[field.key] = boxValue(starting[field.key], field.kind);
  }
  return values;
}

/** Kept settings read back, keeping only settings there are and values a box can hold; null for none kept. */
export function valuesFromText(text: string | null, fields: SettingField[]): SettingValues | null {
  if (!text) return null;
  try {
    const read = JSON.parse(text) as Record<string, unknown>;
    const values: SettingValues = {};
    for (const field of fields) {
      const value = read[field.key];
      if (typeof value === "string" || typeof value === "boolean") values[field.key] = value;
    }
    return values;
  } catch {
    return null;
  }
}

/** The values with one setting added (at its start value), changed, or taken out (null). */
export function withValue(values: SettingValues, key: string, value: SettingValue | null): SettingValues {
  const next = { ...values };
  if (value === null) delete next[key];
  else next[key] = value;
  return next;
}

/** The settings in use, in the order the server lists them. */
export function fieldsInUse(fields: SettingField[], values: SettingValues): SettingField[] {
  return fields.filter((field) => field.key in values);
}

/** The common settings not in use yet: one click adds each. */
export function commonToAdd(fields: SettingField[], values: SettingValues): SettingField[] {
  return fields.filter((field) => field.common && !(field.key in values));
}

function searchText(field: SettingField): string {
  return `${field.key} ${field.label} ${field.where} ${field.group} ${field.doc}`.toLowerCase();
}

/** The settings not in use that hold every word typed (in their name, path, group or help), names first. */
export function findFields(fields: SettingField[], values: SettingValues, text: string): SettingField[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = fields.filter(
    (field) => !(field.key in values) && words.every((word) => searchText(field).includes(word)),
  );
  const isNamed = (field: SettingField) =>
    words.some((word) => `${field.key} ${field.label}`.toLowerCase().includes(word));
  return [...found.filter(isNamed), ...found.filter((field) => !isNamed(field))].slice(0, MOST_FOUND);
}

/** What a setting takes, in words: its range or its choices. */
export function takesText(field: SettingField): string {
  if (field.kind === "choice") return field.choices.join(" · ");
  const isNumber = field.kind === "integer" || field.kind === "float";
  if (isNumber && field.low !== null && field.high !== null) return `${field.low} to ${field.high}`;
  if (field.kind === "list") return "one per line";
  if (field.kind === "json") return "JSON";
  return "";
}

/** What a setting's value means, where Bedrock's own word doesn't say it. */
const CHOICE_NOTES: Record<string, string> = {
  HYBRID: "By meaning and by keywords: finds exact names and IDs too",
  SEMANTIC: "By meaning alone",
  standard: "The model's usual speed and price",
  optimized: "Faster, where the model and region offer it",
};

/** A setting's choices as a menu, in Bedrock's own words, with what each means where it's known. */
export function choiceMenu(choices: string[], picked: string): MenuGroup[] {
  const options = choices.map((choice) => ({ ...plainOption(choice), isName: true, note: CHOICE_NOTES[choice] ?? "" }));
  return withPicked(oneGroup(options), picked);
}

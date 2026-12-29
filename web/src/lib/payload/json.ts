/**
 * JSON read without losing anything: how deep it goes before it's parsed, whole numbers longer than JavaScript keeps, keys
 * written twice, and the text laid out from its own words.
 */

import type { Plain } from "./types";

const TOKENS = /[{}[\],:]|"[^"\\]*(?:\\.[^"\\]*)*"|[^\s{}[\],:"]+/g;
const LONG_DIGITS = /\d{16}/;
const POSITION = /position (\d+)/;
const INDENT = "  ";
const OPENS = new Set(["{", "["]);
const CLOSES = new Set(["}", "]"]);

export interface JsonDepth {
  /** The most brackets open at once. */
  deepest: number;
  /** Whether it ends with brackets or a text still open. */
  isOpen: boolean;
}

/** How deep a JSON text's brackets go, counted without parsing it, so a text made to overflow a parser never reaches one. */
export function jsonDepth(text: string): JsonDepth {
  let depth = 0;
  let deepest = 0;
  let isInText = false;
  for (let at = 0; at < text.length; at++) {
    const character = text[at] as string;
    if (isInText) {
      if (character === "\\") at++;
      else if (character === '"') isInText = false;
    } else if (character === '"') isInText = true;
    else if (OPENS.has(character)) {
      depth++;
      deepest = Math.max(deepest, depth);
    } else if (CLOSES.has(character)) depth--;
  }
  return { deepest, isOpen: depth > 0 || isInText };
}

/** Keeps a whole number JavaScript would round as its digits. */
function keepingDigits(_key: string, value: unknown, context?: { source?: string }): unknown {
  const isRounded = typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value);
  return isRounded && context?.source ? context.source : value;
}

/** The value a JSON text holds; undefined when it isn't JSON. */
export function parseJson(text: string): Plain | undefined {
  try {
    return JSON.parse(text, LONG_DIGITS.test(text) ? keepingDigits : undefined) as Plain;
  } catch {
    return undefined;
  }
}

/** The line a JSON text goes wrong on: the last one when the parser doesn't say. */
export function brokenLine(text: string): number {
  try {
    JSON.parse(text);
  } catch (problem) {
    const [, position] = POSITION.exec(String(problem)) ?? [];
    if (position) return text.slice(0, Number(position)).split("\n").length;
  }
  return text.split("\n").length;
}

/** The keys some map of a JSON text holds more than once. */
export function repeatedKeys(text: string): string[] {
  const open: Set<string>[] = [];
  const repeated = new Set<string>();
  const tokens = text.match(TOKENS) ?? [];
  tokens.forEach((token, at) => {
    if (OPENS.has(token)) open.push(new Set());
    else if (CLOSES.has(token)) open.pop();
    else if (tokens[at + 1] === ":") {
      const keys = open.at(-1);
      if (keys?.has(token)) repeated.add(JSON.parse(token) as string);
      keys?.add(token);
    }
  });
  return [...repeated];
}

/** JSON an item to a line, made of its own words, so a long number or a key written twice stays as it was. */
export function layOutJson(text: string): string {
  const written: string[] = [];
  let depth = 0;
  let previous = "";
  const newLine = () => written.push("\n", INDENT.repeat(depth));
  for (const [token] of text.matchAll(TOKENS)) {
    if (CLOSES.has(token)) {
      depth--;
      if (!OPENS.has(previous)) newLine();
    } else if (OPENS.has(previous) || previous === ",") newLine();
    written.push(token === ":" ? ": " : token);
    if (OPENS.has(token)) depth++;
    previous = token;
  }
  return written.join("");
}

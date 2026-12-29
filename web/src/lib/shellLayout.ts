/**
 * A long AWS CLI command laid out to be read, as AWS's own docs write one: the operation on the first line, then each
 * option on a line of its own, the JSON it's given opened up when it's too long for one. It's still the same command: a
 * line ends in a backslash where the command goes on, and only JSON inside quotes gains spaces, which AWS ignores. A
 * short command, one laid out by whoever wrote it, and any other program's stay as they are. Pure, so Vitest checks it.
 */

import { isAwsCli, shellTokens, type Token } from "./shell";

/** The longest line that's still read at a glance, in the narrowest boxes that hold a command. */
const WIDEST = 64;
const INDENT = "    ";
const JSON_INDENT = "  ";
const GOES_ON = " \\";
const JSON_TOKEN = /[{}[\],:]|"[^"\\]*(?:\\.[^"\\]*)*"|[^\s{}[\],:"]+/g;

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The parts of an object or a list, cut at its own commas, each as one line of text. */
function partsOf(inside: string[]): string[] {
  const parts: string[] = [];
  let part = "";
  let depth = 0;
  for (const token of inside) {
    if (token === "," && depth === 0) {
      parts.push(part);
      part = "";
      continue;
    }
    if (token === "{" || token === "[") depth += 1;
    if (token === "}" || token === "]") depth -= 1;
    part += token === ":" || token === "," ? `${token} ` : token;
  }
  return part ? [...parts, part] : parts;
}

/**
 * JSON with whatever fits left on one line, and the rest opened a part to a line. `before` is what its first line
 * follows. The text is moved about, never read into numbers and written back, so a long ID keeps every digit.
 */
function openedJson(text: string, before: string, indent: string): string {
  const tokens = text.match(JSON_TOKEN) ?? [];
  const open = tokens[0] ?? "";
  const parts = open === "{" || open === "[" ? partsOf(tokens.slice(1, -1)) : [];
  const oneLine = parts.length ? `${open}${parts.join(", ")}${tokens[tokens.length - 1]}` : tokens.join("");
  if (!parts.length || before.length + oneLine.length <= WIDEST) return oneLine;

  const inner = indent + JSON_INDENT;
  const lines = parts.map((part) => {
    const key = open === "{" ? (/^"[^"\\]*(?:\\.[^"\\]*)*": /.exec(part)?.[0] ?? "") : "";
    return `${inner}${key}${openedJson(part.slice(key.length), inner + key, inner)}`;
  });
  return `${open}\n${lines.join(",\n")}\n${indent}${tokens[tokens.length - 1]}`;
}

/** A quoted value as it goes on `line`: JSON that's too long for it opened up, anything else as written. */
function quotedValue(text: string, line: string): string {
  const inside = text.slice(1, -1);
  const isLong = line.length + text.length > WIDEST;
  if (!isLong || !/^'\s*[[{]/.test(text) || !isJson(inside)) return text;
  return `'${openedJson(inside, `${line}'`, INDENT)}'`;
}

function layOutLine(tokens: Token[]): string {
  const lines: string[] = [];
  let line = "";
  let depth = 0;
  let isAws = false;
  let isProgramNext = true;

  tokens.forEach(({ kind, text }, index) => {
    const isWordStart = index === 0 || tokens[index - 1]?.kind === "space";
    const isOption = kind === "word" && isWordStart && /^--[a-z]/.test(text);
    if (kind === "operator") depth += text === "$(" || text === "(" ? 1 : text === ")" ? -1 : 0;

    if (isOption && isAws && depth === 0) {
      lines.push(line.trimEnd() + GOES_ON);
      line = INDENT;
    }
    if (kind === "word" && isProgramNext && !/^\w+=/.test(text)) {
      isAws = text === "aws";
      isProgramNext = false;
    }
    if (kind === "space" && !line) return;
    line += kind === "quoted" ? quotedValue(text, line.slice(line.lastIndexOf("\n") + 1)) : text;

    if (kind !== "operator" || depth !== 0) return;
    isProgramNext = !/^[<>]+$/.test(text);
    if (text === "&&" || text === "||") {
      lines.push(line);
      line = "";
    }
  });
  return [...lines, line].join("\n");
}

/** The snippet with each long AWS CLI command in it over several lines. */
export function layOutCommand(text: string): string {
  if (!isAwsCli(text) || text.split("\n").every((line) => line.length <= WIDEST)) return text;
  const lines: Token[][] = [[]];
  for (const token of shellTokens(text)) {
    if (token.kind === "newline") {
      lines.push([]);
      continue;
    }
    const isLaidOut = token.text.includes("\n");
    if (isLaidOut) return text;
    lines[lines.length - 1]?.push(token);
  }
  return lines
    .map((tokens) => {
      const line = tokens.map((token) => token.text).join("");
      return line.length > WIDEST ? layOutLine(tokens) : line;
    })
    .join("\n");
}

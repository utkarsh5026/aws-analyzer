/**
 * JSON laid out to be read, a value to a line and two spaces a level: a file that's all on one line, or a JSON Lines
 * file, each of its lines a value. The text is moved about, never read into numbers and written back, so
 * 12345678901234567890 stays that number and a key written twice stays twice. Each line made knows the line of the file
 * it came from. Pure, so Vitest checks it.
 */

const INDENT = "  ";
const JSON_FILE = /\.(json|jsonl|ndjson)$/i;
const BYTE_ORDER_MARK = "\uFEFF";
const CLOSING: Record<string, string> = { "{": "}", "[": "]" };
const TOKEN = /[{}[\],:]|"[^"\\]*(?:\\.[^"\\]*)*"|[^\s{}[\],:"]+/g;

export const NOT_JSON = "It isn't valid JSON, so it's shown as it is";
export const LAID_OUT = "It's laid out already";

/** JSON laid out, and for each of its lines the line it came from, from 1. */
export interface Formatted {
  text: string;
  cameFrom: number[];
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function isJsonLines(text: string): boolean {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.length > 1 && lines.every(isJson);
}

/** Lays out text that's known to be JSON, or JSON values one after another. */
function layOut(source: string): Formatted {
  const lines: string[] = [];
  const cameFrom: number[] = [];
  let shown = "";
  let depth = 0;
  let sourceLine = 1;
  let nextBreak = source.indexOf("\n");
  let opened = "";
  let isValueOver = false;

  const endLine = () => {
    lines.push(shown);
    shown = "";
  };
  const write = (piece: string) => {
    if (!shown) {
      cameFrom.push(sourceLine);
      shown = INDENT.repeat(depth);
    }
    shown += piece;
  };

  for (const { 0: token, index } of source.matchAll(TOKEN)) {
    while (nextBreak >= 0 && nextBreak < index) {
      sourceLine += 1;
      nextBreak = source.indexOf("\n", nextBreak + 1);
    }
    const isEmptied = opened !== "" && CLOSING[opened] === token;
    if (opened && !isEmptied) {
      endLine();
      depth += 1;
    }
    opened = "";
    if (isValueOver && depth === 0) endLine();
    isValueOver = false;

    if (token in CLOSING) {
      write(token);
      opened = token;
    } else if (token === ",") {
      write(token);
      endLine();
    } else if (token === ":") {
      write(": ");
    } else {
      if ((token === "}" || token === "]") && !isEmptied) {
        endLine();
        depth -= 1;
      }
      write(token);
      isValueOver = true;
    }
  }
  if (shown) endLine();
  return { text: lines.join("\n"), cameFrom };
}

/** One JSON value laid out, or null when `text` isn't one. */
export function formattedJson(text: string): Formatted | null {
  return isJson(text) ? layOut(text) : null;
}

export function isJsonFile(path: string): boolean {
  return JSON_FILE.test(path);
}

/** A JSON or JSON Lines file laid out, or why it's better shown as it is. */
export function formattedFile(source: string): Formatted | string {
  const text = source.startsWith(BYTE_ORDER_MARK) ? source.slice(BYTE_ORDER_MARK.length) : source;
  if (!isJson(text) && !isJsonLines(text)) return NOT_JSON;
  const formatted = layOut(text);
  return formatted.text === text.trimEnd() ? LAID_OUT : formatted;
}

/** Where a line of the file is once it's laid out; 0, no line, stays 0. */
export function formattedLine({ cameFrom }: Formatted, line: number): number {
  if (line < 1) return 0;
  const at = cameFrom.findIndex((from) => from >= line);
  return at < 0 ? cameFrom.length : at + 1;
}

/** The line of the file that a line laid out came from. */
export function fileLine({ cameFrom }: Formatted, line: number): number {
  return cameFrom[line - 1] ?? line;
}

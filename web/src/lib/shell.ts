/**
 * A shell command as coloured pieces, for the AWS CLI lines the page gives to copy: Lezer has no shell parser, so this
 * reads the words itself and gives them the `tok-*` classes the stylesheet colours other code by. The program, `aws`'s
 * service and operation, options, quoted text (JSON inside quotes in its own colours), addresses, numbers, variables,
 * `<placeholders>` and comments each stand apart. It only colours: every character comes back, in order. Also says
 * which language a snippet is in when what sent it doesn't. Pure, so Vitest checks it.
 */

import type { Piece } from "./codeTree";

const PROGRAM = "tok-keyword tok-definition";
const SUBCOMMAND = "tok-function";
/** An option also stays whole at the end of a line: cut at a hyphen, it reads as two words. */
const OPTION = "tok-typeName tw:whitespace-nowrap";
const STRING = "tok-string";
const ADDRESS = "tok-url";
const NUMBER = "tok-number";
const VARIABLE = "tok-propertyName";
const PLACEHOLDER = "tok-meta";
const OPERATOR = "tok-operator";
const COMMENT = "tok-comment";
const PLAIN = "";

/** How many words after a program say what it does: `aws s3api put-object`, `pip install`. */
const SUBCOMMANDS: Record<string, number> = { aws: 2, "aws-analyzer": 1, conda: 1, docker: 1, git: 1, pip: 1, uv: 1 };

type Kind = "space" | "newline" | "comment" | "joined" | "placeholder" | "quoted" | "variable" | "operator" | "word";

/** What a command can hold, tried in order at each place; the last takes any one character left. */
const TOKENS: [Kind, RegExp][] = [
  ["newline", /\n/y],
  ["space", /[^\S\n]+/y],
  ["joined", /\\\n/y],
  ["placeholder", /<[A-Za-z][\w .-]*>/y],
  ["quoted", /'[^']*'?|"(?:[^"\\]|\\[\s\S])*"?/y],
  ["variable", /\$\{[^}]*\}|\$\w+/y],
  ["operator", /\$\(|&&|\|\||>>|[|&;()<>]/y],
  ["word", /(?:\\[^\n]|[^\s'"$|&;()<>\\])+/y],
  ["word", /[\s\S]/y],
];

const JSON_PIECES = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;

export interface Token {
  kind: Kind;
  text: string;
}

/** Where the reader is in a command: whether a program comes next, and how many of its subcommands are still to come. */
interface Place {
  isProgramNext: boolean;
  subcommandsLeft: number;
  isWordStart: boolean;
}

function newCommand(): Place {
  return { isProgramNext: true, subcommandsLeft: 0, isWordStart: true };
}

function tokenAt(text: string, at: number): Token {
  for (const [kind, pattern] of TOKENS) {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) return { kind, text: found[0] };
  }
  return { kind: "word", text: text.charAt(at) };
}

/** JSON written inside quotes, its keys, values and numbers apart; the rest keeps the quotes' colour. */
function quotedPieces(text: string): Piece[] {
  if (!/^['"]\s*[[{]/.test(text)) return [{ text, style: STRING }];
  const pieces: Piece[] = [];
  let at = 0;
  for (const found of text.matchAll(JSON_PIECES)) {
    const [whole, quoted, colon, word] = found;
    if (found.index > at) pieces.push({ text: text.slice(at, found.index), style: OPERATOR });
    if (quoted) {
      pieces.push({ text: quoted, style: colon ? VARIABLE : STRING });
      if (colon) pieces.push({ text: colon, style: OPERATOR });
    } else {
      pieces.push({ text: whole, style: word ? "tok-bool" : NUMBER });
    }
    at = found.index + whole.length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), style: OPERATOR });
  return pieces;
}

function valueStyle(word: string): string {
  if (/^(?:s3|https?):\/\/|^arn:/.test(word)) return ADDRESS;
  return /^\d+(?:\.\d+)?$/.test(word) ? NUMBER : PLAIN;
}

/** An option, its `=value` coloured as a value. */
function optionPieces(word: string): Piece[] {
  const equals = word.indexOf("=");
  if (equals < 0) return [{ text: word, style: OPTION }];
  const value = word.slice(equals + 1);
  const pieces: Piece[] = [
    { text: word.slice(0, equals), style: OPTION },
    { text: "=", style: OPERATOR },
  ];
  return value ? [...pieces, { text: value, style: valueStyle(value) }] : pieces;
}

/** A bare word by where it stands, moving `place` past it. */
function wordPieces(word: string, place: Place): Piece[] {
  if (!place.isWordStart) return [{ text: word, style: valueStyle(word) }];
  if (place.isProgramNext) {
    if (/^\w+=/.test(word)) return [{ text: word, style: VARIABLE }];
    place.isProgramNext = false;
    place.subcommandsLeft = SUBCOMMANDS[word] ?? 0;
    return [{ text: word, style: PROGRAM }];
  }
  if (/^--?[A-Za-z]/.test(word)) return optionPieces(word);
  if (place.subcommandsLeft > 0) {
    place.subcommandsLeft -= 1;
    return [{ text: word, style: SUBCOMMAND }];
  }
  return [{ text: word, style: valueStyle(word) }];
}

const STYLE_OF_KIND: Partial<Record<Kind, string>> = {
  space: PLAIN,
  newline: PLAIN,
  joined: OPERATOR,
  placeholder: PLACEHOLDER,
  variable: VARIABLE,
  operator: OPERATOR,
  comment: COMMENT,
};

function piecesOf(token: Token, place: Place): Piece[] {
  if (token.kind === "quoted") return quotedPieces(token.text);
  if (token.kind === "word") return wordPieces(token.text, place);
  return [{ text: token.text, style: STYLE_OF_KIND[token.kind] ?? PLAIN }];
}

/** The place after a token: a newline or a `|`, `&&`, `;` or `(` starts another command, a redirection doesn't. */
function placeAfter(token: Token, place: Place): Place {
  const isRedirection = /^[<>]+$/.test(token.text);
  if (token.kind === "newline" || (token.kind === "operator" && !isRedirection)) return newCommand();
  const isGap = token.kind === "space" || token.kind === "joined" || token.kind === "operator";
  const isValue = token.kind === "quoted" || token.kind === "variable" || token.kind === "placeholder";
  return { ...place, isWordStart: isGap, isProgramNext: place.isProgramNext && !isValue };
}

/** Pieces put on their lines, one that holds line breaks cut at each. */
function onLines(pieces: Piece[]): Piece[][] {
  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    piece.text.split("\n").forEach((text, index) => {
      if (index) lines.push([]);
      if (text) lines[lines.length - 1]?.push({ text, style: piece.style });
    });
  }
  return lines;
}

/** A command read a token at a time, `see` told of each with the place it stands in. */
function readTokens(text: string, see: (token: Token, place: Place) => void): void {
  let place = newCommand();
  let at = 0;
  while (at < text.length) {
    const isComment = place.isWordStart && text[at] === "#";
    const token: Token = isComment
      ? { kind: "comment", text: text.slice(at).split("\n", 1)[0] ?? "" }
      : tokenAt(text, at);
    see(token, place);
    place = placeAfter(token, place);
    at += token.text.length;
  }
}

/** A shell command's tokens, in order: every character is in one. */
export function shellTokens(text: string): Token[] {
  const tokens: Token[] = [];
  readTokens(text, (token) => tokens.push(token));
  return tokens;
}

/** A shell command's lines as coloured pieces. */
export function shellLines(text: string): Piece[][] {
  const pieces: Piece[] = [];
  readTokens(text, (token, place) => pieces.push(...piecesOf(token, place)));
  return onLines(pieces);
}

const SHELL_START =
  /^(?:\w+=\S+\s+)*(?:aws|aws-analyzer|bash|cd|chmod|conda|cp|curl|docker|export|find|git|jq|mamba|mkdir|pip|rm|sudo|uv|zip)\s/;
const PYTHON_START = /^(?:import |from \S+ import |def |for |with |[A-Za-z_][\w.]* = |[A-Za-z_][\w.]*\()/;

/** Whether a command is the AWS CLI's, past any comment above it. */
export function isAwsCli(text: string): boolean {
  return /^aws\s/.test(firstLine(text));
}

/** The first line that says something: not blank and not a comment. */
function firstLine(text: string): string {
  const lines = text.split("\n").map((line) => line.trim());
  return lines.find((line) => line && !line.startsWith("#")) ?? "";
}

/** The language a snippet is in, from how it starts: 'shell', 'python', 'json', or '' for anything else. */
export function snippetLanguage(text: string): string {
  const first = firstLine(text);
  if (/^[[{]|^"[^"]*"\s*:/.test(first)) return "json";
  if (SHELL_START.test(`${first} `)) return "shell";
  return PYTHON_START.test(first) ? "python" : "";
}

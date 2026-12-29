/**
 * A file's colours and hover details in Monaco, from Lezer. Monaco colours a file by its language, asking for a line at
 * a time with the state the line before left, so each editor has a language of its own whose state is only the line's
 * number, and a line's colours are read from the file's syntax tree. A long file is parsed a slice at a time: it's shown
 * at once and coloured when it's read.
 */

import type { Parser, Tree } from "@lezer/common";
import type { Piece } from "../../lib/codeTree";
import { loadParser } from "../highlight";
import type { OutlineKind } from "../outline";
import { ParsedFile } from "../parsed";
import { scopeOf } from "./colours";
import { monaco } from "./core";

const SLICE_MS = 24;
const FIRST_SLICE_MS = 120;

/** Longer than any run of backticks a line of code holds. */
const FENCE = "`".repeat(12);
const LONGEST_COLOURED = 100_000;
const { SymbolKind } = monaco.languages;
const SYMBOLS: Record<OutlineKind, monaco.languages.SymbolKind> = {
  function: SymbolKind.Function,
  method: SymbolKind.Method,
  class: SymbolKind.Class,
  state: SymbolKind.Object,
};

type Hover = (line: number, column: number) => monaco.languages.Hover | null;

class LineState implements monaco.languages.IState {
  constructor(readonly line: number) {}

  clone(): LineState {
    return this;
  }

  equals(other: monaco.languages.IState): boolean {
    return other instanceof LineState && other.line === this.line;
  }
}

const free: string[] = [];
let made = 0;

/** An editor's language, given back when it closes: Monaco can't forget one. A line on its own (`-line`) has another. */
function takeLanguage(): string {
  const id = free.pop();
  if (id) return id;
  made += 1;
  monaco.languages.register({ id: `aa-code-${made}` });
  monaco.languages.register({ id: `aa-code-${made}-line` });
  return `aa-code-${made}`;
}

function tokensOf(pieces: Piece[]): monaco.languages.IToken[] {
  let startIndex = 0;
  return pieces.map(({ text, style }) => {
    const token = { startIndex, scopes: scopeOf(style) };
    startIndex += text.length;
    return token;
  });
}

/** The outline as Monaco's symbols, one inside another; it keeps the header of the one in view at the top. */
function symbolsOf(file: ParsedFile): monaco.languages.DocumentSymbol[] {
  const outermost: monaco.languages.DocumentSymbol[] = [];
  const holders: monaco.languages.DocumentSymbol[][] = [outermost];
  for (const { name, kind, line, last, depth } of file.outline()) {
    const range = new monaco.Range(line, 1, last, file.lineText(last).length + 1);
    const children: monaco.languages.DocumentSymbol[] = [];
    const symbol = { name, kind: SYMBOLS[kind], detail: "", tags: [], range, selectionRange: range, children };
    (holders[depth] ?? outermost).push(symbol);
    holders[depth + 1] = children;
  }
  return outermost;
}

/** Parses `text`, letting the page breathe between slices; null once `isWanted` says it no longer matters. */
async function parse(parser: Parser, text: string, isWanted: () => boolean): Promise<Tree | null> {
  const work = parser.startParse(text);
  let until = performance.now() + FIRST_SLICE_MS;
  for (;;) {
    const tree = work.advance();
    if (tree) return tree;
    if (performance.now() < until) continue;
    await new Promise((next) => setTimeout(next));
    if (!isWanted()) return null;
    until = performance.now() + SLICE_MS;
  }
}

/** The language of one editor, and the file it shows as far as it's been read. */
export class FileLanguage {
  readonly id = takeLanguage();
  file = new ParsedFile("");
  private readonly hover: monaco.IDisposable;
  private drawn: monaco.IDisposable[] = [];
  private lineAlone = 0;

  constructor(hover: Hover) {
    this.hover = monaco.languages.registerHoverProvider(this.id, {
      provideHover: (_, { lineNumber, column }) => hover(lineNumber, column),
    });
  }

  /** Reads another file; done once it's all in colour, or another took its place. */
  async read(text: string, language: string): Promise<void> {
    const file = new ParsedFile(text);
    this.file = file;
    const parser = await loadParser(language);
    const isWanted = () => this.file === file;
    if (!isWanted()) return;
    const tree = parser ? await parse(parser, text, isWanted) : null;
    if (!isWanted()) return;
    this.file = tree ? file.withTree(tree) : file;
    this.colour();
  }

  private colour(): void {
    const { file } = this;
    this.forget();
    const start = () => new LineState(1);
    this.drawn = [
      monaco.languages.setTokensProvider(this.id, {
        getInitialState: start,
        tokenize: (text, state) => {
          const { line } = state as LineState;
          const isRead = text.length <= LONGEST_COLOURED && text === file.lineText(line);
          return { tokens: isRead ? tokensOf(file.lineInColour(line)) : [], endState: new LineState(line + 1) };
        },
      }),
      monaco.languages.setTokensProvider(`${this.id}-line`, {
        getInitialState: start,
        tokenize: (_, state) => ({ tokens: tokensOf(this.lineTrimmed()), endState: state }),
      }),
      monaco.languages.registerDocumentSymbolProvider(this.id, { provideDocumentSymbols: () => symbolsOf(file) }),
    ];
  }

  private lineTrimmed(): Piece[] {
    const [first, ...rest] = this.file.lineInColour(this.lineAlone);
    return first ? [{ ...first, text: first.text.trimStart() }, ...rest] : [];
  }

  /** One of the file's lines in colour, as Markdown, for a hover. */
  asMarkdown(line: number): monaco.IMarkdownString {
    this.lineAlone = line;
    const code = this.file.lineText(line).trim();
    return { value: `${FENCE}${this.id}-line\n${code}\n${FENCE}` };
  }

  private forget(): void {
    for (const each of this.drawn) each.dispose();
  }

  dispose(): void {
    this.file = new ParsedFile("");
    this.hover.dispose();
    this.forget();
    free.push(this.id);
  }
}

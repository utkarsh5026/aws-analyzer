/**
 * Code to read in colour, by the highlighter the Code tab uses (code/highlight.ts, loaded with import()): plain until
 * it's in, and plain when it's too long to colour a word at a time. A shell command is coloured at once, by
 * lib/shell.ts, since Lezer has no parser for one.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { type Piece, plainLines } from "../lib/codeTree";
import { shellLines, snippetLanguage } from "../lib/shell";

const COLOURED_MOST_CHARS = 200_000;
const SHELL = "shell";
/** Cascadia Code, its ligatures off so `--` and `!=` read as they're typed. */
const CODE_FONT = "aa-code-lines tw:font-code tw:[font-feature-settings:'calt'_0,'liga'_0]";

type Highlighter = typeof import("../code/highlight");
type Parser = Awaited<ReturnType<Highlighter["loadParser"]>>;

/** The code's lines as coloured pieces; a language with no colours, or '', stays plain. */
export function useCodeLines(code: string, language: string): Piece[][] {
  const [colours, setColours] = useState<{ highlighter: Highlighter; parser: Parser; language: string } | null>(null);
  const isColoured = code.length <= COLOURED_MOST_CHARS;
  useEffect(() => {
    if (!isColoured || language === SHELL) return;
    let isCurrent = true;
    import("../code/highlight")
      .then(async (highlighter) => {
        const parser = await highlighter.loadParser(language);
        if (isCurrent) setColours({ highlighter, parser, language });
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [language, isColoured]);
  return useMemo(() => {
    if (isColoured && language === SHELL) return shellLines(code);
    if (!colours || colours.language !== language || !isColoured) return plainLines(code);
    return colours.highlighter.highlightLines(code, colours.parser);
  }, [colours, code, language, isColoured]);
}

/** Code as written, in colour, for inside a `<pre>` or a `<code>`; its language is read from the text when not given. */
export function CodeText({ text, language }: { text: string; language?: string }) {
  const lines = useCodeLines(text, language ?? snippetLanguage(text));
  return (
    <span class={CODE_FONT}>
      {lines.map((pieces, index) => (
        <span key={index}>
          {pieces.map((piece, at) => (
            <span key={at} class={piece.style}>
              {piece.text}
            </span>
          ))}
          {index < lines.length - 1 ? "\n" : ""}
        </span>
      ))}
    </span>
  );
}

/** JSON as written, in colour, for inside a `<pre>`. */
export function JsonText({ text }: { text: string }) {
  return (
    <code class="tw:[font:inherit]">
      <CodeText text={text} language="json" />
    </code>
  );
}

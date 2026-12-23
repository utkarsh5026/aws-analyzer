/**
 * Code to read in colour, by the highlighter the Code tab uses (code/highlight.ts, loaded with import()): plain until
 * it's in, and plain when it's too long to colour a word at a time.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { type Piece, plainLines } from "../lib/codeTree";

const COLOURED_MOST_CHARS = 200_000;

type Highlighter = typeof import("../code/highlight");
type Parser = Awaited<ReturnType<Highlighter["loadParser"]>>;

/** The code's lines as coloured pieces; a language with no colours, 'shell' or '', stays plain. */
export function useCodeLines(code: string, language: string): Piece[][] {
  const [colours, setColours] = useState<{ highlighter: Highlighter; parser: Parser; language: string } | null>(null);
  const isColoured = code.length <= COLOURED_MOST_CHARS;
  useEffect(() => {
    if (!isColoured) return;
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
    if (!colours || colours.language !== language || !isColoured) return plainLines(code);
    return colours.highlighter.highlightLines(code, colours.parser);
  }, [colours, code, language, isColoured]);
}

/** JSON as written, in colour, for inside a `<pre>`. */
export function JsonText({ text }: { text: string }) {
  const lines = useCodeLines(text, "json");
  return (
    <code class="aa-code-lines tw:[font:inherit]">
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
    </code>
  );
}

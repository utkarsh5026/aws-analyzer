/**
 * A text as it's written: numbered lines in its language's colours, a thousand at a time, or as one run of text.
 */

import { useState } from "preact/hooks";
import { sourceOf } from "../../lib/payload/detect";
import type { Payload, PayloadKind } from "../../lib/payload/types";
import { xmlPieces } from "../../lib/payload/xml";
import { humanSize } from "../../lib/progress";
import { useCodeLines } from "../Coloured";
import { useReading } from "./reading";
import { Marked, MORE_BUTTON } from "./Value";

const LINES_AT_ONCE = 1_000;
const CHARS_AT_ONCE = 60_000;
const LANGUAGES: Partial<Record<PayloadKind, string>> = {
  json: "json",
  lines: "json",
  jwt: "json",
  map: "json",
  list: "json",
  broken: "json",
  yaml: "yaml",
};

/** The first `pages` pages of a text, cut at whole lines when its lines are short enough. */
function firstPages(text: string, pages: number): string {
  const cut = text.slice(0, pages * CHARS_AT_ONCE);
  return cut
    .split("\n")
    .slice(0, pages * LINES_AT_ONCE)
    .join("\n");
}

function ShowMore({ left, onMore }: { left: number; onMore: () => void }) {
  if (left <= 1) return null;
  return (
    <button type="button" class={`${MORE_BUTTON} tw:mt-2`} onClick={onMore}>
      {`Show more, ${humanSize(left)} left`}
    </button>
  );
}

/** A payload's source, numbered; `marked` is a line to point at. */
export function SourceLines({ payload, marked = 0 }: { payload: Payload; marked?: number }) {
  const [pages, setPages] = useState(1);
  const source = sourceOf(payload);
  const shown = firstPages(source, Math.max(pages, Math.ceil(marked / LINES_AT_ONCE)));
  const coloured = useCodeLines(shown, LANGUAGES[payload.kind] ?? "");
  const lines = payload.kind === "xml" ? xmlPieces(shown) : coloured;
  return (
    <div class="aa-pl-source aa-code-lines tw:font-mono tw:text-[.8rem] tw:leading-[1.65]">
      {lines.map((pieces, at) => (
        <div key={at} class={`tw:flex${at + 1 === marked ? " tw:bg-bad-soft" : ""}`}>
          <span class="tw:flex-none tw:w-12 tw:pr-3.5 tw:text-right tw:text-muted tw:select-none">{at + 1}</span>
          <code class="tw:[font:inherit] tw:min-w-0 tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
            {pieces.length
              ? pieces.map((piece, place) => (
                  <span key={place} class={piece.style}>
                    {piece.text}
                  </span>
                ))
              : " "}
          </code>
        </div>
      ))}
      <ShowMore left={source.length - shown.length} onMore={() => setPages(pages + 1)} />
    </div>
  );
}

/** Text as it is, a part at a time. */
export function PlainText({ text }: { text: string }) {
  const { words } = useReading();
  const [pages, setPages] = useState(1);
  const shown = text.slice(0, pages * CHARS_AT_ONCE);
  return (
    <div>
      <div class="aa-pl-text tw:font-mono tw:text-[.8rem] tw:leading-[1.65] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
        {shown ? <Marked text={shown} words={words} /> : <span class="tw:text-muted">empty text</span>}
      </div>
      <ShowMore left={text.length - shown.length} onMore={() => setPages(pages + 1)} />
    </div>
  );
}

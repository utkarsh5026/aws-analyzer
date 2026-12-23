/**
 * The code a run went through, a line at a time: the lines that ran shaded, the ones after it stopped faded, the line
 * it stopped on in red with its error and whether it's new, and when a line logged beside it. Colours come from the
 * Code tab's highlighter; every word is text.
 */

import type { RunCodeLine, RunPage, RunSide } from "../../../api/run";
import { CODE_TAB, functionPage } from "../../../lib/pages";
import { isFailed, reachedWords } from "../../../lib/runPage";
import { useCodeLines } from "../../Coloured";
import { B_NOTE, OV_PANEL, OV_PANEL_HEAD, PILL, QUIET } from "../../look";

const LANGUAGES: Record<string, string> = {
  py: "python",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
};
const BOX = [
  "aa-run-code aa-code-lines tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-lg tw:overflow-hidden tw:bg-paper",
  "tw:font-mono tw:text-[.75rem] tw:leading-[1.6]",
].join(" ");
const LINE = [
  "aa-run-code-line tw:grid tw:grid-cols-[34px_54px_minmax(0,1fr)_auto] tw:gap-x-2 tw:pr-2 tw:items-start",
  "tw:[&.aa-ran]:bg-[color-mix(in_srgb,var(--accent)_6%,var(--surface))]",
  "tw:[&.aa-stopped]:bg-bad-soft tw:[&.aa-not]:opacity-50",
].join(" ");
const NUMBER = "tw:text-right tw:text-muted tw:opacity-70 tw:select-none";
const TIME = "tw:text-right tw:text-muted tw:[.aa-stopped_&]:text-bad tw:[.aa-stopped_&]:font-semibold";
const TEXT = "tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]";
const NOTE = "aa-run-code-note tw:py-1.5 tw:pl-[104px] tw:pr-3 tw:bg-bad-soft tw:font-sans tw:text-[.8rem]";
const MARK_NOTE = "aa-run-code-mark tw:py-1 tw:pl-[104px] tw:pr-3 tw:font-sans tw:text-[.76rem] tw:text-muted";

const LINE_CLASSES: Record<string, string> = { ran: "aa-ran", stopped: "aa-stopped", "not reached": "aa-not" };

function languageOf(file: string): string {
  return LANGUAGES[file.split(".").at(-1) ?? ""] ?? "";
}

function StopNote({ page, side, line }: { page: RunPage; side: RunSide; line: RunCodeLine }) {
  return (
    <li class={NOTE}>
      {line.is_new ? (
        <span class={`${PILL} aa-tone-bad tw:mr-2`}>{`new since version ${side.code.since_version}`}</span>
      ) : null}
      <strong class="tw:text-bad tw:font-semibold">{page.run.error?.summary ?? "It stopped here."}</strong>
    </li>
  );
}

function timeWords(line: RunCodeLine): string {
  const [first] = line.logged_at;
  return first === undefined ? "" : `${first.toFixed(2)} s`;
}

function CodeLines({ page, side }: { page: RunPage; side: RunSide }) {
  const { code } = side;
  const coloured = useCodeLines(code.lines.map((line) => line.text).join("\n"), languageOf(code.file));
  const showsMarks = !isFailed(page.run);
  return (
    <ol class={BOX}>
      {code.lines.map((line, index) => (
        <>
          <li
            key={line.number}
            class={`${LINE} ${LINE_CLASSES[line.state] ?? ""}`}
            title={line.state ? reachedWords(line.state) : undefined}
          >
            <span class={NUMBER}>{line.number}</span>
            <span class={TIME}>{timeWords(line)}</span>
            <code class={TEXT}>
              {coloured[index]?.map((piece, at) => (
                <span key={at} class={piece.style}>
                  {piece.text}
                </span>
              ))}
            </code>
            {line.is_new && line.state !== "stopped" ? (
              <span class={`${PILL} tw:font-sans tw:text-[.68rem]`}>new</span>
            ) : null}
          </li>
          {line.state === "stopped" ? <StopNote page={page} side={side} line={line} /> : null}
          {showsMarks
            ? line.marks.map((mark) => (
                <li key={mark.label} class={MARK_NOTE}>
                  <strong class="tw:text-warn tw:font-semibold">{`${mark.label}. `}</strong>
                  {mark.detail}
                </li>
              ))
            : null}
        </>
      ))}
    </ol>
  );
}

function legendWords(side: RunSide): string {
  const isKnown = side.code.lines.some((line) => line.state);
  if (!isKnown) return "The log doesn't say which lines ran: a log line of its own on the way would.";
  return "Shaded lines ran, by what the log and the traceback say. Faded ones weren't reached; the rest may have run.";
}

export function RunCodePanel({ page, side }: { page: RunPage; side: RunSide }) {
  const { code } = side;
  const first = code.lines[0]?.number;
  const last = code.lines.at(-1)?.number;
  const place: Record<string, string> = { file: code.file };
  if (code.line) place.line = String(code.line);
  return (
    <section id="aa-run-code" class={`${OV_PANEL} tw:scroll-mt-28`} aria-label="What the code did">
      <div class={OV_PANEL_HEAD}>
        <h2>What the code did</h2>
        {code.file ? (
          <span>
            {first ? `lines ${first} to ${last} of ${code.file} · ` : ""}
            <a href={functionPage(page.function, CODE_TAB, place)}>open in Code</a>
          </span>
        ) : null}
      </div>
      {code.changed && code.lines.length ? (
        <p class={`${B_NOTE} aa-b-warn tw:mt-0`}>
          The function was updated after this run, so it may have run different code from what's shown.
        </p>
      ) : null}
      {code.note ? <p class={QUIET}>{code.note}</p> : null}
      {code.lines.length ? (
        <>
          <CodeLines page={page} side={side} />
          <p class={`${QUIET} tw:mt-2 tw:mb-0 tw:text-[.78rem]`}>{legendWords(side)}</p>
        </>
      ) : null}
    </section>
  );
}

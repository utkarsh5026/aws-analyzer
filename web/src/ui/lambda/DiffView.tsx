/**
 * One changed file, line by line: its number on each side, the lines taken out and put in tinted, the code in its
 * language's colours, and under a line that makes an AWS call the old code didn't, the call and the permission it
 * needs. Each side is coloured on its own, since the two together aren't a program.
 */

import { useMemo } from "preact/hooks";
import type { FileChange, NewCall } from "../../api/changes";
import { callsByLine, type DiffRow, diffRows, linesSkipped } from "../../lib/changes";
import { languageOf, type Piece } from "../../lib/codeTree";
import { useCodeLines } from "../Coloured";
import { QUIET } from "../look";

const LINES = [
  "aa-ch-lines aa-code-lines tw:grid tw:grid-cols-[auto_auto_auto_minmax(max-content,1fr)] tw:overflow-x-auto",
  "tw:[font:.79rem/1.65_var(--code)] tw:[font-feature-settings:'calt'_0,'liga'_0] tw:py-1",
].join(" ");
const ROW = [
  "aa-ch-row tw:grid tw:grid-cols-subgrid tw:col-span-4",
  "tw:[&.aa-added]:[background:color-mix(in_srgb,var(--ok)_12%,transparent)]",
  "tw:[&.aa-removed]:[background:color-mix(in_srgb,var(--bad)_10%,transparent)]",
].join(" ");
const NUMBER = "tw:min-w-[2.6rem] tw:px-1.5 tw:text-right tw:text-muted tw:select-none tw:opacity-70";
const SIGN = [
  "tw:w-5 tw:text-center tw:select-none tw:font-semibold tw:[.aa-added_&]:text-ok tw:[.aa-removed_&]:text-bad",
].join(" ");
const HUNK = [
  "aa-ch-hunk tw:col-span-4 tw:py-0.5 tw:px-3.5 tw:my-1 tw:bg-paper tw:text-muted tw:text-[.74rem]",
  "tw:[font-family:var(--sans)] tw:first:mt-0 tw:first:hidden",
].join(" ");
const CALL = [
  "aa-ch-call tw:col-start-4 tw:m-0 tw:pb-1 tw:text-muted tw:[font:.76rem_var(--sans)]",
  "tw:[&_code]:font-mono tw:[&_code]:text-ink",
].join(" ");
const SIGNS: Record<string, string> = { added: "+", removed: "−", same: "" };

/** Each row's coloured pieces, the new side's rows and the old side's coloured apart. */
function usePieces(rows: DiffRow[], language: string): Piece[][] {
  const newRows = useMemo(() => rows.filter((row) => row.kind === "same" || row.kind === "added"), [rows]);
  const oldRows = useMemo(() => rows.filter((row) => row.kind === "removed"), [rows]);
  const newLines = useCodeLines(newRows.map((row) => row.text).join("\n"), language);
  const oldLines = useCodeLines(oldRows.map((row) => row.text).join("\n"), language);
  let nextNew = 0;
  let nextOld = 0;
  return rows.map((row) => {
    if (row.kind === "hunk") return [];
    const line = row.kind === "removed" ? oldLines[nextOld++] : newLines[nextNew++];
    return line ?? [{ text: row.text, style: "" }];
  });
}

function skippedWords(count: number): string {
  if (!count) return "⋯";
  return count === 1 ? "1 unchanged line" : `${count.toLocaleString("en-US")} unchanged lines`;
}

function Line({ row, pieces, calls }: { row: DiffRow; pieces: Piece[]; calls: NewCall[] }) {
  return (
    <div class={`${ROW} aa-${row.kind}`}>
      <span class={NUMBER}>{row.old ?? ""}</span>
      <span class={NUMBER}>{row.new ?? ""}</span>
      <span class={SIGN}>{SIGNS[row.kind]}</span>
      <span class="tw:whitespace-pre tw:pr-4">
        {pieces.map((piece, at) => (
          <span key={at} class={piece.style}>
            {piece.text}
          </span>
        ))}
      </span>
      {calls.map((call) => (
        <p key={call.label} class={CALL}>
          {`New here: ${call.label}. Its role needs `}
          <code>{call.permission}</code>
        </p>
      ))}
    </div>
  );
}

/** The file's diff, or why there isn't one. */
export function DiffView({ file, calls }: { file: FileChange; calls: NewCall[] }) {
  const rows = useMemo(() => diffRows(file.lines), [file]);
  const pieces = usePieces(rows, languageOf(file.path));
  const marked = callsByLine(calls, file.path);
  if (!rows.length) return <p class={`${QUIET} tw:m-0 tw:p-4`}>{noLines(file)}</p>;
  return (
    <>
      <div class={LINES}>
        {rows.map((row, at) =>
          row.kind === "hunk" ? (
            <div key={at} class={HUNK}>
              {skippedWords(linesSkipped(rows, at))}
            </div>
          ) : (
            <Line
              key={at}
              row={row}
              pieces={pieces[at] ?? []}
              calls={row.kind === "added" ? (marked.get(row.new ?? 0) ?? []) : []}
            />
          ),
        )}
      </div>
      {file.truncated ? (
        <p class={`${QUIET} tw:m-0 tw:py-2 tw:px-4 tw:border-t tw:border-line`}>
          {`Cut short here: the whole change is +${file.added.toLocaleString("en-US")} −${file.removed.toLocaleString("en-US")} lines.`}
        </p>
      ) : null}
    </>
  );
}

function noLines(file: FileChange): string {
  if (file.note) return `Not compared line by line: ${file.note}.`;
  if (file.truncated) return "Its lines aren't shown: the files before it filled what one comparison sends.";
  return "Its bytes differ, but no line does (line endings, or an empty file).";
}

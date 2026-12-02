/**
 * A run's log as the Logs tab shows it under a run's row, in the page's own colours, so it follows the theme: each line with its time from the
 * run's start (the clock time on hover), its level as a badge, its body (a traceback's frames marked and the function's
 * own failing line picked out, a JSON line's fields as key=value chips, a REPORT line's numbers as chips), and the
 * lines a search matched marked. RunLog adds the toolbar (every line, its own, errors and warnings; wrap; copy) and
 * opens a failed run on the lines around its problem, with Show all to unfold the rest. Every word is text (JSX
 * escapes it), never HTML: a log line is whatever the function wrote.
 */

import { ChevronsUpDown, WrapText } from "lucide-preact";
import { useState } from "preact/hooks";
import type { RunInfo, RunLine } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import {
  bodyRows,
  keepsLine,
  LINE_MODES,
  type LineMode,
  levelBadge,
  linesText,
  problemWindow,
  reportChips,
  sinceStart,
} from "../../lib/logLines";
import { Icon } from "../Icon";

const OPENS_ON_PROBLEM = new Set(["failed", "timeout", "logged"]);

function clockTime(iso: string): string {
  const when = new Date(iso);
  const ms = String(when.getMilliseconds()).padStart(3, "0");
  return `${when.toLocaleString("en-GB", { hour12: false })}.${ms}`;
}

function LineBody({ line }: { line: RunLine }) {
  if (line.numbers) {
    return (
      <span class="aa-log-chips">
        {reportChips(line.numbers).map((chip) => (
          <span key={chip.label} class="aa-log-chip">
            <span class="aa-log-key">{chip.label}</span> {chip.value}
          </span>
        ))}
      </span>
    );
  }
  return (
    <>
      {bodyRows(line.body || line.text, line.failing).map((row, index) => (
        <span key={index} class={`aa-log-row aa-log-${row.kind}${row.hot ? " aa-log-hot" : ""}`}>
          {row.text}
        </span>
      ))}
      {line.fields.length ? (
        <span class="aa-log-chips">
          {line.fields.map((field) => (
            <span key={field.key} class="aa-log-chip">
              <span class="aa-log-key">{field.key}</span>={field.value}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}

function lineClass(line: RunLine): string {
  const level = line.level || (line.error ? "error" : "plain");
  return `aa-log-line aa-log-lv-${level}${line.matched ? " aa-log-matched" : ""}`;
}

/** A run's lines, oldest first; `start` is when the run began, for each line's time from it. */
export function RunLines({ lines, start, wrap = true }: { lines: RunLine[]; start: string; wrap?: boolean }) {
  return (
    <ol class={`aa-log${wrap ? "" : " aa-log-nowrap"}`}>
      {lines.map((line, index) => (
        <li key={index} class={lineClass(line)}>
          <span class="aa-log-at" title={clockTime(line.time)}>
            {sinceStart(line.time, start)}
          </span>
          <span class="aa-log-badge">{levelBadge(line)}</span>
          <span class="aa-log-body">
            <LineBody line={line} />
          </span>
        </li>
      ))}
    </ol>
  );
}

function Gap({ count, where, onShow }: { count: number; where: string; onShow: () => void }) {
  if (!count) return null;
  return (
    <button type="button" class="aa-log-gap" onClick={onShow}>
      <Icon of={ChevronsUpDown} />
      {`${count} ${count === 1 ? "line" : "lines"} ${where}`}
    </button>
  );
}

/** The toolbar and the lines of one run; a failed run opens on the lines around its problem. */
export function RunLog({ run }: { run: RunInfo }) {
  const [mode, setMode] = useState<LineMode>("all");
  const [wrap, setWrap] = useState(true);
  const [whole, setWhole] = useState(!OPENS_ON_PROBLEM.has(run.status));

  const kept = run.lines.filter((line) => keepsLine(mode, line));
  const around = whole || mode === "problems" ? null : problemWindow(kept);
  const shown = around ? kept.slice(around.from, around.to) : kept;
  return (
    <div class="aa-log-box">
      <div class="aa-log-tools">
        <fieldset class="aa-log-modes">
          <legend class="aa-sr">Which lines</legend>
          {LINE_MODES.map((each) => (
            <button
              key={each.key}
              type="button"
              class={each.key === mode ? "aa-on" : ""}
              aria-pressed={each.key === mode}
              onClick={() => setMode(each.key)}
            >
              {each.label}
            </button>
          ))}
        </fieldset>
        <span class="aa-log-count">{`${shown.length} of ${run.lines.length} lines`}</span>
        <span class="aa-log-actions">
          <button type="button" class="aa-ghost" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
            <Icon of={WrapText} />
            {wrap ? "Wrap on" : "Wrap off"}
          </button>
          <CopyButton text={linesText(run.lines)} label="Copy lines" />
        </span>
      </div>
      {around ? <Gap count={around.from} where="before the problem" onShow={() => setWhole(true)} /> : null}
      {shown.length ? (
        <RunLines lines={shown} start={run.start} wrap={wrap} />
      ) : (
        <p class="aa-log-none">No lines of this kind in this run.</p>
      )}
      {around ? <Gap count={kept.length - around.to} where="after the problem" onShow={() => setWhole(true)} /> : null}
    </div>
  );
}

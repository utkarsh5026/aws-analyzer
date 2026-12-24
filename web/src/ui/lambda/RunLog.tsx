/**
 * A run's log as the Logs tab shows it under a run's row, in the page's own colours, so it follows the theme: each line with its time from the
 * run's start (the clock time on hover), its level as a badge, its body (a traceback's frames marked and the function's
 * own failing line picked out, a JSON line's fields as key=value chips, a REPORT line's numbers as chips), and the
 * lines a search matched marked. RunLog adds the toolbar (every line, its own, errors and warnings; wrap; copy) and
 * opens a failed run on the lines around its problem, with Show all to unfold the rest. Every word is text (JSX
 * escapes it), never HTML: a log line is whatever the function wrote.
 */

import { ChevronsUpDown, WrapText } from "lucide-preact";
import { Fragment } from "preact";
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
import { GHOST, SR } from "../look";

const LOG_CHIPS = "aa-log-chips tw:flex tw:flex-wrap tw:gap-[4px_6px] tw:mt-0.5";
const LOG_CHIP = "aa-log-chip tw:py-0 tw:px-1.5 tw:[border:1px_solid_var(--log-rule)] tw:rounded-sm tw:text-[.72rem]";
const LOG_KEY = "aa-log-key tw:[color:var(--log-key)]";
const LOG_ROW = [
  "aa-log-row tw:[.aa-log-lv-error_:where(&).aa-log-text]:[color:var(--log-bad)] tw:block",
  "tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:[.aa-log-nowrap_&]:whitespace-pre",
  "tw:[.aa-log-nowrap_&]:overflow-hidden tw:[.aa-log-nowrap_&]:text-ellipsis",
  "tw:[:where(&).aa-log-frame]:[color:var(--log-dim)] tw:[:where(&).aa-log-code]:[color:var(--log-ink)]",
].join(" ");
const LOG_HOT = [
  "aa-log-hot tw:[&:is(html_*)]:[color:var(--log-bad)] tw:font-semibold",
  "tw:[background:color-mix(in_srgb,var(--log-bad)_14%,transparent)] tw:rounded-[3px]",
].join(" ");
const LOG_LINE = [
  "aa-log-line tw:grid tw:grid-cols-[5.6em_5.4em_minmax(0,1fr)] tw:gap-2.5 tw:py-[1px] tw:px-3",
  "tw:text-[.76rem] tw:leading-[1.6] tw:hover:[background:var(--log-bar)]",
  "tw:[:where(&).aa-log-lv-error]:[background:var(--log-bad-ground)]",
  "tw:[:where(&):is(html_*).aa-log-lv-error:hover]:[background:var(--log-bad-ground)]",
].join(" ");
const LOG_MATCHED = [
  "aa-log-matched tw:[box-shadow:inset_3px_0_0_var(--log-warn)]",
  "tw:[&:is(html_*)]:[background:var(--log-mark)]",
].join(" ");
const LOG = [
  "aa-log tw:[.aa-run-open_&]:max-h-[560px] tw:flex-1 tw:min-h-0 tw:m-0 tw:pt-1.5 tw:px-0 tw:pb-2.5",
  "tw:overflow-auto tw:list-none tw:font-mono tw:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[.aa-err-runs_&]:max-h-[320px]",
].join(" ");
const LOG_BADGE = [
  "aa-log-badge tw:[align-self:start] tw:[justify-self:start] tw:mt-0.5 tw:text-[.64rem]",
  "tw:font-semibold tw:[letter-spacing:.04em] tw:[color:var(--log-dim)]",
  "tw:[.aa-log-lv-info_&]:[color:var(--log-info)] tw:[.aa-log-lv-debug_&]:[color:var(--log-dim)]",
  "tw:[.aa-log-lv-platform_&]:[color:var(--log-dim)] tw:[.aa-log-lv-warn_&]:[color:var(--log-warn)]",
  "tw:[.aa-log-lv-error_&]:[color:var(--log-bad)] tw:[.aa-log-lv-report_&]:[color:var(--log-ok)]",
].join(" ");
const LOG_BODY = [
  "aa-log-body tw:[.aa-log-lv-platform_&]:[color:var(--log-dim)]",
  "tw:[.aa-log-lv-warn_&]:[color:var(--log-warn)] tw:min-w-0",
].join(" ");
const LOG_GAP = [
  "aa-log-gap tw:flex tw:items-center tw:gap-1.5 tw:w-full tw:py-1 tw:px-3 tw:[border-right-width:0]",
  "tw:[border-right-style:none] tw:border-r-current tw:[border-left-width:0]",
  "tw:[border-left-style:none] tw:border-l-current tw:[border-top:1px_dashed_var(--log-rule)]",
  "tw:[border-bottom:1px_dashed_var(--log-rule)] tw:[background:none] tw:[color:var(--log-dim)]",
  "tw:[font:.74rem_var(--mono)] tw:text-left tw:cursor-pointer tw:hover:[color:var(--log-ink)]",
  "tw:hover:[background:var(--log-bar)]",
].join(" ");
const LOG_SILENCE = [
  "aa-log-silence tw:py-2.5 tw:pl-[calc(11em+32px)] tw:pr-3 tw:text-[.76rem] tw:font-sans tw:[color:var(--log-dim)]",
  "tw:[background:repeating-linear-gradient(135deg,var(--log-bar)_0_5px,transparent_5px_11px)]",
].join(" ");
export const LOG_BOX = [
  "aa-log-box tw:[--log-ground:var(--paper)] tw:[--log-bar:var(--paper-2)] tw:[--log-rule:var(--line)]",
  "tw:[--log-ink:var(--ink)] tw:[--log-dim:var(--muted)] tw:[--log-info:var(--accent-deep)]",
  "tw:[--log-warn:var(--warn)] tw:[--log-bad:var(--bad)] tw:[--log-bad-ground:var(--bad-soft)]",
  "tw:[--log-ok:var(--ok)] tw:[--log-key:var(--accent-deep)] tw:[--log-mark:var(--accent-soft)]",
  "tw:flex-1 tw:min-h-0 tw:flex tw:flex-col tw:overflow-hidden tw:border tw:border-line tw:rounded-lg",
  "tw:[background:var(--log-ground)] tw:[color:var(--log-ink)]",
  "tw:[&:is(html_*)_:is(button):focus-visible]:[outline:2px_solid_var(--log-key)]",
  "tw:[&_:is(button):focus-visible]:[outline-offset:2px]",
].join(" ");
const LOG_TOOLS = [
  "aa-log-tools tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:py-2 tw:px-2.5",
  "tw:[border-bottom:1px_solid_var(--log-rule)] tw:[background:var(--log-bar)]",
].join(" ");
const LOG_MODES = [
  "aa-log-modes tw:inline-flex tw:gap-0.5 tw:m-0 tw:p-0.5 tw:[border:1px_solid_var(--log-rule)]",
  "tw:rounded-[7px] tw:[&_button]:py-[3px] tw:[&_button]:px-[9px] tw:[&_button]:border-0",
  "tw:[&:is(html_*)_button]:rounded-[5px] tw:[&_button]:[background:none]",
  "tw:[&:is(html_*)_button]:[color:var(--log-dim)] tw:[&:is(html_*)_button]:text-[.76rem]",
  "tw:[&_button]:cursor-pointer tw:[&_button.aa-on]:[background:var(--log-ink)]",
  "tw:[&_button.aa-on]:[color:var(--log-ground)]",
].join(" ");

const OPENS_ON_PROBLEM = new Set(["failed", "timeout", "logged"]);

function clockTime(iso: string): string {
  const when = new Date(iso);
  const ms = String(when.getMilliseconds()).padStart(3, "0");
  return `${when.toLocaleString("en-GB", { hour12: false })}.${ms}`;
}

function LineBody({ line }: { line: RunLine }) {
  if (line.numbers) {
    return (
      <span class={LOG_CHIPS}>
        {reportChips(line.numbers).map((chip) => (
          <span key={chip.label} class={LOG_CHIP}>
            <span class={LOG_KEY}>{chip.label}</span> {chip.value}
          </span>
        ))}
      </span>
    );
  }
  return (
    <>
      {bodyRows(line.body || line.text, line.failing).map((row, index) => (
        <span key={index} class={`${LOG_ROW} aa-log-${row.kind}${row.hot ? ` ${LOG_HOT}` : ""}`}>
          {row.text}
        </span>
      ))}
      {line.fields.length ? (
        <span class={LOG_CHIPS}>
          {line.fields.map((field) => (
            <span key={field.key} class={LOG_CHIP}>
              <span class={LOG_KEY}>{field.key}</span>={field.value}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}

function lineClass(line: RunLine): string {
  const level = line.level || (line.error ? "error" : "plain");
  return `${LOG_LINE} aa-log-lv-${level}${line.matched ? ` ${LOG_MATCHED}` : ""}`;
}

interface RunLinesProps {
  lines: RunLine[];
  start: string;
  wrap?: boolean;
  /** What to say before some of the lines (a silence), by the line's place. */
  notes?: Map<number, string>;
}

/** A run's lines, oldest first; `start` is when the run began, for each line's time from it. */
export function RunLines({ lines, start, wrap = true, notes }: RunLinesProps) {
  return (
    <ol class={`${LOG}${wrap ? "" : " aa-log-nowrap"}`}>
      {lines.map((line, index) => (
        <Fragment key={index}>
          {notes?.has(index) ? <li class={LOG_SILENCE}>{notes.get(index)}</li> : null}
          <li class={lineClass(line)}>
            <span
              class="aa-log-at tw:[color:var(--log-dim)] tw:text-right tw:whitespace-nowrap"
              title={clockTime(line.time)}
            >
              {sinceStart(line.time, start)}
            </span>
            <span class={LOG_BADGE}>{levelBadge(line)}</span>
            <span class={LOG_BODY}>
              <LineBody line={line} />
            </span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

function Gap({ count, where, onShow }: { count: number; where: string; onShow: () => void }) {
  if (!count) return null;
  return (
    <button type="button" class={LOG_GAP} onClick={onShow}>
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
    <div class={LOG_BOX}>
      <div class={LOG_TOOLS}>
        <fieldset class={LOG_MODES}>
          <legend class={SR}>Which lines</legend>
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
        <span class="aa-log-count tw:[color:var(--log-dim)] tw:text-[.74rem]">{`${shown.length} of ${run.lines.length} lines`}</span>
        <span class="aa-log-actions tw:flex tw:gap-1.5 tw:ml-auto">
          <button type="button" class={GHOST} aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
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
        <p class="aa-log-none tw:m-0 tw:py-3.5 tw:px-3 tw:[color:var(--log-dim)] tw:text-[.8rem]">
          No lines of this kind in this run.
        </p>
      )}
      {around ? <Gap count={kept.length - around.to} where="after the problem" onShow={() => setWhole(true)} /> : null}
    </div>
  );
}

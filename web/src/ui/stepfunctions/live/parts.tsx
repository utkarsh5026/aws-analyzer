/** What the live logs' two layouts, flow and track share: a lane's colour, a log line, how a task ended. */

import type { LucideIcon } from "lucide-preact";
import { Check, Square, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Cell, LogLine, Sift, Span } from "../../../lib/liveRun";
import { endingWords } from "../../../lib/liveWords";
import { secondsWords } from "../../../lib/machinePage";
import { Icon } from "../../Icon";
import { LevelMark, LogText } from "../../LogLook";
import type { Watch } from "./useWatch";

const LANE_COLOURS = ["var(--accent)", "var(--ft-array)", "var(--ft-image)", "var(--ft-table)"];

/** A lane's colour, as the custom property its parts read. */
export function laneStyle(lane: number): Record<string, string> {
  return { "--lane": LANE_COLOURS[lane % LANE_COLOURS.length] ?? "var(--accent)" };
}

export const TIME = [
  "aa-lx-t tw:font-mono tw:text-[.7rem] tw:leading-[1.7] tw:text-muted tw:text-right tw:py-px tw:pr-2.5",
  "tw:whitespace-nowrap",
].join(" ");
const LINE = [
  "aa-lx-line tw:font-mono tw:text-[.765rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:py-px",
  "tw:[overflow-wrap:anywhere] tw:[font-feature-settings:'calt'_0,'liga'_0] tw:rounded-[3px]",
  "tw:[&.aa-lv-warn]:text-warn tw:[&.aa-lv-error]:text-bad tw:[&.aa-lv-error]:font-medium",
  "tw:[&.aa-lv-sys]:font-sans tw:[&.aa-lv-sys]:text-muted tw:[&.aa-lv-debug]:text-muted",
  "tw:[&.aa-lit]:motion-safe:[animation:aa-lit_1.8s_ease-out]",
].join(" ");
const FIELD = "tw:ml-2.5 tw:text-muted tw:font-normal tw:text-[.94em]";
const FOUND = "tw:bg-[var(--code-found)] tw:text-inherit tw:rounded-xs";
/** A drawing on every line would say nothing: only the lines that say how something went get one. */
const MARKED_LEVELS = new Set(["error", "warn", "ok"]);
const ENDING = [
  "aa-lx-ending tw:flex tw:flex-wrap tw:items-center tw:gap-x-1.5 tw:text-[.76rem] tw:pt-0.5 tw:pb-2 tw:text-ok",
  "tw:[&.aa-failed]:text-bad tw:[&.aa-stopped]:text-muted",
].join(" ");
const POP = "aa-lx-pop tw:motion-safe:[animation:aa-rise_.28s_cubic-bezier(.2,.8,.2,1)_both]";
const ENDING_ICONS: Record<string, LucideIcon> = { failed: X, stopped: Square };

/** The class of something that just happened, decided once as it's first drawn. */
export function usePop(watch: Watch): string {
  const [pop] = useState(() => (watch.isFresh.current ? POP : ""));
  return pop;
}

/** A moment of the log, as short as it can be: '640ms', '12.4s'. */
export function clockShort(at: number): string {
  if (at < 60) return at < 1 ? `${Math.max(0, Math.round(at * 1000))}ms` : `${at.toFixed(1)}s`;
  return secondsWords(at).replace(" ", "");
}

/** Text with what's looked for marked in it. */
export function Marked({ text, words }: { text: string; words: string }): ComponentChildren {
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark class={FOUND}>{text.slice(at, at + words.length)}</mark>
      <Marked text={text.slice(at + words.length)} words={words} />
    </>
  );
}

/** One line: its text and its other fields after it, what's looked for marked. */
export function Line({ line, sift }: { line: LogLine; sift: Sift }) {
  return (
    <div class={`${LINE} aa-lv-${line.level || "info"}`} data-line={line.key}>
      {MARKED_LEVELS.has(line.level) ? <LevelMark level={line.level} /> : null}
      <LogText text={line.text} words={[sift.words]} markClass={FOUND} />
      {line.fields.map((field) => (
        <span key={field.key} class={FIELD}>
          <span class="tw:text-accent-deep">{field.key}</span>{" "}
          <LogText text={field.value} words={[sift.words]} markClass={FOUND} />
        </span>
      ))}
    </div>
  );
}

export function Ending({ span }: { span: Span }) {
  const { status } = span.step;
  return (
    <div class={`${ENDING} aa-${status}`}>
      <Icon of={ENDING_ICONS[status] ?? Check} size={13} alone />
      {endingWords(span)}
      {span.memory ? <span class="tw:text-muted tw:text-[.73rem]">{span.memory}</span> : null}
    </div>
  );
}

/** A cell's line or ending. */
export function CellBody({ cell, sift }: { cell: Cell; sift: Sift }) {
  return cell.line ? <Line line={cell.line} sift={sift} /> : <Ending span={cell.span} />;
}

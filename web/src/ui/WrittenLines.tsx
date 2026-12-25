/**
 * A few lines of a log as they were written, each with its time and its level's badge: what an ECS task or a Glue run
 * wrote last. An error's text is red, and `box` styles the list.
 */

import type { Ref } from "preact";
import type { WrittenLine } from "../api/logLine";
import { clockTime } from "../lib/ecs";
import { LevelBadge, LogText } from "./LogLook";

const LINES = [
  "tw:m-0 tw:p-0 tw:list-none tw:font-mono tw:text-[.78rem] tw:leading-[1.65] tw:bg-paper tw:border",
  "tw:border-line tw:rounded-lg tw:py-2.5 tw:[font-variant-ligatures:none]",
].join(" ");
const LINE = [
  "tw:grid tw:grid-cols-[6em_5.5em_minmax(0,1fr)] tw:gap-3 tw:px-3.5",
  "tw:[&.aa-lv-error]:text-bad tw:[&.aa-lv-warn]:bg-warn-wash",
].join(" ");
/** The lines that say what went wrong. */
const TELLING = "aa-telling tw:bg-bad-soft tw:[box-shadow:inset_3px_0_0_var(--bad)]";

interface Props {
  lines: WrittenLine[];
  label: string;
  box: string;
  list?: Ref<HTMLOListElement>;
}

export function WrittenLines({ lines, label, box, list = null }: Props) {
  return (
    <ol ref={list} class={`${box} ${LINES}`} aria-label={label}>
      {lines.map((line, index) => (
        <li key={index} class={`${LINE} aa-lv-${line.level || "none"}${line.is_telling ? ` ${TELLING}` : ""}`}>
          <time class="tw:text-muted" dateTime={line.at}>
            {clockTime(line.at)}
          </time>
          <span>
            <LevelBadge level={line.level} />
          </span>
          <span class="tw:whitespace-pre-wrap tw:wrap-anywhere">
            <LogText text={line.text} />
          </span>
        </li>
      ))}
    </ol>
  );
}

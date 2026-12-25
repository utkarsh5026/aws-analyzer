/**
 * What a log line looks like wherever the page shows one: its level as a badge, the same colour and drawing everywhere
 * (red is an error, amber a warning, green something that worked, blue information, violet detail), and its text with
 * its IDs in violet and the words searched for marked. An error's or a service's own line keeps its one colour.
 */

import type { LucideIcon } from "lucide-preact";
import { Bug, CircleCheck, CircleX, Info, TriangleAlert } from "lucide-preact";
import { lineParts } from "../lib/logText";

const BADGE = [
  "aa-level tw:inline-flex tw:items-center tw:gap-1 tw:py-px tw:pl-1 tw:pr-1.5 tw:rounded-[5px] tw:font-mono tw:text-[.66rem]",
  "tw:leading-[1.5] tw:font-semibold tw:[letter-spacing:.03em] tw:whitespace-nowrap",
  "tw:text-[var(--level)] tw:bg-[color-mix(in_srgb,var(--level)_13%,transparent)]",
].join(" ");
const SOLID = "tw:[&&]:bg-bad tw:[&&]:text-surface";
const ALONE = "aa-level tw:inline-block tw:[vertical-align:-0.15em] tw:mr-1.5 tw:text-[var(--level)]";
/** A word that isn't one of the levels (Lambda's START, REPORT), or none. */
const PLAIN = "aa-level tw:font-mono tw:text-[.66rem] tw:leading-[1.7] tw:font-semibold tw:text-muted";
const ID = [
  "aa-log-id tw:text-id",
  "tw:[:is(.aa-error,.aa-quieter)_.aa-lg-headline_&]:text-inherit",
  "tw:[:is(.aa-log-lv-error,.aa-log-lv-platform,.aa-lv-error)_&]:text-inherit",
].join(" ");
const MARK = "tw:bg-warn-soft tw:text-ink tw:rounded-[2px] tw:shadow-[0_0_0_1px_var(--warn-ring)]";

interface Look {
  word: string;
  colour: string;
  icon: LucideIcon;
}

const LOOKS: Record<string, Look> = {
  error: { word: "ERROR", colour: "var(--bad)", icon: CircleX },
  warn: { word: "WARN", colour: "var(--warn)", icon: TriangleAlert },
  ok: { word: "OK", colour: "var(--level-ok)", icon: CircleCheck },
  info: { word: "INFO", colour: "var(--level-info)", icon: Info },
  debug: { word: "DEBUG", colour: "var(--log-id)", icon: Bug },
};
const ICON_SIZE = 11;
const ALONE_SIZE = 13;
const LINE_WIDTH = 2.4;

/** A line's level as a badge; one it doesn't know shows `word` plainly, or nothing. */
export function LevelBadge({ level, word = "" }: { level: string; word?: string }) {
  const look = LOOKS[level];
  if (!look) return word ? <span class={PLAIN}>{word}</span> : null;
  const { icon: Drawing } = look;
  return (
    <span class={level === "error" ? `${BADGE} ${SOLID}` : BADGE} style={{ "--level": look.colour }}>
      <Drawing size={ICON_SIZE} strokeWidth={LINE_WIDTH} aria-hidden="true" />
      {look.word}
    </span>
  );
}

/** The badge's drawing alone, for a narrow column. */
export function LevelMark({ level }: { level: string }) {
  const look = LOOKS[level];
  if (!look) return null;
  const { icon: Drawing } = look;
  return (
    <span class={ALONE} style={{ "--level": look.colour }} role="img" aria-label={look.word} title={look.word}>
      <Drawing size={ALONE_SIZE} strokeWidth={LINE_WIDTH} aria-hidden="true" />
    </span>
  );
}

/** A line's text, its IDs in their colour and `words` marked. */
export function LogText({
  text,
  words = [],
  markClass = MARK,
}: {
  text: string;
  words?: string[];
  markClass?: string;
}) {
  return (
    <>
      {lineParts(text, words).map((part, index) => {
        const said = part.isMarked ? <mark class={markClass}>{part.text}</mark> : part.text;
        return part.isId ? (
          <span key={index} class={ID}>
            {said}
          </span>
        ) : (
          said
        );
      })}
    </>
  );
}

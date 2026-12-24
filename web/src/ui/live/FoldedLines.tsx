/**
 * Live lines, newest first, a heading per minute, or for a few quiet ones together. The lines of one log group
 * that say the same under a heading can be folded into one with how many there were; a click opens them. Told when something is opened, so the list can be held
 * still while it's read.
 */

import type { RefObject } from "preact";
import { useState } from "preact/hooks";
import type { PageLine } from "../../api/logs";
import { counted, type Fold, firstStretches, type Stretch, shapeWords, stretchesOf } from "../../lib/liveBoard";
import { lineTime } from "../../lib/logsPage";
import { FACE, GroupDot, ITEM, LEVEL, LIST, LineRow, levelClass, Marked, ONE_LINE, PLATFORM } from "../logs/LineList";
import { GHOST, QUIET } from "../look";

const ROWS_AT_ONCE = 100;
const FOLDED_SHOWN = 50;
const HEAD = [
  "aa-lv-minute tw:flex tw:items-center tw:gap-2.5 tw:py-1 tw:px-3.5 tw:bg-paper tw:font-sans tw:text-muted",
  "tw:text-[.76rem] tw:[li+li_>_&]:border-t tw:[li+li_>_&]:border-t-line tw:border-b tw:border-b-line tw:[&_b]:text-ink",
].join(" ");
const COUNT = [
  "aa-lv-count tw:font-sans tw:text-[.74rem] tw:font-semibold tw:py-px tw:px-2 tw:rounded-full tw:bg-paper-2",
  "tw:text-muted tw:[.aa-error_&]:text-bad",
].join(" ");
const FOLD_FACE = `${FACE} tw:grid-cols-[max-content_11.5em_3.8em_minmax(0,1fr)_max-content]!`;
const INSIDE = "tw:m-0 tw:p-0 tw:list-none tw:border-t tw:border-t-line tw:[box-shadow:inset_3px_0_0_var(--accent)]";

interface ListProps {
  words: string[];
  colours: Map<string, number>;
  onOpen?: (() => void) | undefined;
  onPoint?: ((line: PageLine | null) => void) | undefined;
}

function FoldRow({ fold, words, colours, onOpen, onPoint }: ListProps & { fold: Fold }) {
  const [isOpen, setOpen] = useState(false);
  const [newest] = fold.lines;
  if (!newest) return null;
  const now = new Date();
  const colour = colours.get(newest.group) ?? 0;
  if (fold.lines.length === 1)
    return <LineRow line={newest} words={words} colour={colour} now={now} onOpen={onOpen} onPoint={onPoint} />;
  const older = fold.lines.length - FOLDED_SHOWN;
  const toggle = () => {
    if (!isOpen) onOpen?.();
    setOpen(!isOpen);
  };
  return (
    <li
      class={`${ITEM} aa-lv-fold${levelClass(newest.level)}`}
      onPointerEnter={() => onPoint?.(newest)}
      onPointerLeave={() => onPoint?.(null)}
    >
      <button type="button" class={FOLD_FACE} aria-expanded={isOpen} onClick={toggle}>
        <time class="tw:text-muted tw:whitespace-nowrap" dateTime={newest.time}>
          {lineTime(newest.time, now)}
        </time>
        <span class={`tw:flex tw:items-center tw:gap-1.5 ${ONE_LINE}`} title={newest.group}>
          <GroupDot place={colour} />
          <span class={ONE_LINE}>{newest.label}</span>
        </span>
        <span class={LEVEL}>{newest.level === PLATFORM ? "" : newest.level}</span>
        <span class={`aa-lg-headline ${ONE_LINE}`}>
          <Marked text={shapeWords(newest.shape)} words={words} />
        </span>
        <span class={COUNT}>{`${fold.lines.length.toLocaleString("en-US")}×`}</span>
      </button>
      {isOpen ? (
        <ol class={INSIDE}>
          {fold.lines.slice(0, FOLDED_SHOWN).map((line) => (
            <LineRow key={line.id} line={line} words={words} colour={colour} now={now} onPoint={onPoint} />
          ))}
          {older > 0 ? (
            <li
              class={`${QUIET} tw:py-1.5 tw:px-3.5 tw:font-sans`}
            >{`${counted(older, "older one")} not shown here: turn off Fold repeats to see them.`}</li>
          ) : null}
        </ol>
      ) : null}
    </li>
  );
}

const TO_THE_MINUTE = 3;

function StretchLines({ stretch, ...list }: ListProps & { stretch: Stretch }) {
  const clock = (at: number) => lineTime(new Date(at).toISOString(), new Date()).slice(0, -TO_THE_MINUTE);
  const when =
    stretch.end === stretch.start ? clock(stretch.start) : `${clock(stretch.start)} to ${clock(stretch.end)}`;
  return (
    <li>
      <div class={HEAD}>
        <b>{when}</b>
        <span>{counted(stretch.lines, "line")}</span>
        {stretch.errors ? <span class="tw:text-bad">{counted(stretch.errors, "error")}</span> : null}
      </div>
      <ol class="tw:m-0 tw:p-0 tw:list-none">
        {stretch.folds.map((fold) => (
          <FoldRow key={fold.key} fold={fold} {...list} />
        ))}
      </ol>
    </li>
  );
}

interface FoldedLinesProps extends ListProps {
  lines: PageLine[];
  isFolding: boolean;
  empty: string;
  listRef: RefObject<HTMLDivElement | null>;
}

export function FoldedLines({ lines, isFolding, empty, listRef, ...list }: FoldedLinesProps) {
  const [most, setMost] = useState(ROWS_AT_ONCE);
  const { shown, left } = firstStretches(stretchesOf(lines, isFolding), most);
  return (
    <div ref={listRef} class="aa-lv-list tw:min-w-0 tw:[scroll-margin-top:calc(var(--bar)+70px)]">
      {shown.length ? (
        <ol class={LIST} aria-label="Live lines, newest first">
          {shown.map((stretch) => (
            <StretchLines key={stretch.start} stretch={stretch} {...list} />
          ))}
        </ol>
      ) : (
        <p class={`${QUIET} tw:m-0 tw:py-6 tw:text-center tw:border tw:border-line tw:rounded-xl tw:bg-surface`}>
          {empty}
        </p>
      )}
      {left ? (
        <button
          type="button"
          class={`${GHOST} tw:mt-2.5`}
          onClick={() => {
            list.onOpen?.();
            setMost(most + ROWS_AT_ONCE);
          }}
        >
          {`Show more (${left.toLocaleString("en-US")} left)`}
        </button>
      ) : null}
    </div>
  );
}

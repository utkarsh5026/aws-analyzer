/**
 * Lines of many log groups in one list, newest first: when, which log group (its colour the same all down the page),
 * its level and what it says; a click opens the whole message, its fields, the lines written around it in its stream,
 * the request it belongs to and its Lambda run. ↑ ↓, or j and k, go from line to line. Every word of a line is drawn as text: anyone can write a log line.
 */

import { ArrowRight, EyeOff, Filter, ListPlus, Route } from "lucide-preact";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { AroundPage, PageLine } from "../../api/logs";
import { CopyButton } from "../../blocks/actions";
import {
  aroundAddress,
  GROUP_COLOURS,
  groupLinesPage,
  isAskable,
  lineTime,
  markedParts,
  PLATFORM,
  type ReadMark,
  runLink,
} from "../../lib/logsPage";
import { lineRequestPage } from "../../lib/logsTrace";
import { Icon } from "../Icon";
import { GHOST, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { useRead } from "../useRead";

const LIST = [
  "aa-lg-lines tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden",
  "tw:font-mono tw:[font-feature-settings:'calt'_0,'liga'_0] tw:text-[.78rem]",
].join(" ");
const ITEM = [
  "aa-lg-line tw:[&+&]:border-t tw:[&+&]:border-t-line tw:[content-visibility:auto]",
  "tw:[contain-intrinsic-size:auto_30px]",
].join(" ");
const FACE = [
  "aa-lg-face tw:grid tw:grid-cols-[max-content_11.5em_3.8em_minmax(0,1fr)] tw:gap-3 tw:items-baseline tw:w-full tw:py-1.5",
  "tw:px-3.5 tw:border-0 tw:[background:none] tw:[font:inherit] tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:[.aa-quieter_>_&]:text-muted tw:hover:bg-paper tw:[.aa-error_>_&]:bg-bad-soft tw:[.aa-open_>_&]:bg-accent-soft",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const ONE_LINE = "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
export const LINE_LEVEL = [
  "aa-lg-level tw:text-[.68rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.04em] tw:text-muted",
  "tw:[.aa-error_&]:text-bad tw:[.aa-warn_&]:text-warn",
].join(" ");
const WHOLE = [
  "aa-lg-whole tw:flex tw:flex-col tw:gap-2.5 tw:pt-2.5 tw:pb-3.5 tw:px-3.5 tw:bg-paper tw:border-t",
  "tw:border-t-line",
].join(" ");
const MESSAGE = [
  "aa-lg-message tw:m-0 tw:max-h-[420px] tw:overflow-auto tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[font:inherit] tw:leading-[1.6]",
].join(" ");
const FIELDS = [
  "aa-lg-fields tw:grid tw:grid-cols-[max-content_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-0.5 tw:m-0 tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const ACTIONS = "tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:font-sans";
const AROUND = [
  "aa-lg-around tw:relative tw:m-0 tw:p-0 tw:list-none tw:max-h-[360px] tw:overflow-auto tw:border tw:border-line tw:rounded-lg",
  "tw:bg-surface tw:[&_li]:grid tw:[&_li]:grid-cols-[8.6em_minmax(0,1fr)] tw:[&_li]:gap-3 tw:[&_li]:py-0.5",
  "tw:[&_li]:px-3 tw:[&_li.aa-this]:bg-accent-soft tw:[&_li.aa-error]:text-bad",
].join(" ");
const MARK_ROW = [
  "aa-lg-mark tw:flex tw:flex-wrap tw:gap-2 tw:py-1.5 tw:px-3.5 tw:border-y tw:border-y-line tw:text-muted",
  "tw:font-sans tw:text-[.8rem] tw:[background:repeating-linear-gradient(135deg,var(--paper-2)_0_3px,var(--surface)_3px_8px)]",
].join(" ");
const MARK = "tw:bg-warn-soft tw:text-ink tw:rounded-[2px] tw:shadow-[0_0_0_1px_var(--warn-ring)]";

/** Hues a turn apart that read on light and dark, none of them the red that means an error. */
const HUES = [28, 205, 265, 165, 48, 310, 230, 95];

export function groupColour(place: number): string {
  return `hsl(${HUES[place % GROUP_COLOURS] ?? 0} 48% 52%)`;
}

/** A log group's dot, in its colour. */
export function GroupDot({ place }: { place: number }) {
  return (
    <span
      class="aa-lg-dot tw:inline-block tw:flex-none tw:w-2 tw:h-2 tw:rounded-full"
      style={{ background: groupColour(place) }}
      aria-hidden="true"
    />
  );
}

function Marked({ text, words }: { text: string; words: string[] }) {
  return (
    <>
      {markedParts(text, words).map((part, index) =>
        part.isMarked ? (
          <mark key={index} class={MARK}>
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** What a service writes about a run itself (Lambda's START, END and REPORT) reads quieter than the code's lines. */
export function levelClass(level: string): string {
  if (level === PLATFORM) return " aa-quieter";
  if (level === "error") return " aa-error";
  return level === "warn" ? " aa-warn" : "";
}

/** The lines written just before and after `line` in its own stream, oldest first. */
function Around({ line }: { line: PageLine }) {
  const { data, error, reading } = useRead<AroundPage>(aroundAddress(line));
  const now = new Date();
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const here = list.current?.querySelector<HTMLElement>(".aa-this");
    if (list.current && here) list.current.scrollTop = here.offsetTop - list.current.clientHeight / 2;
  }, [data]);
  if (error) return <Trouble>{`Couldn't read the lines around it: ${error}`}</Trouble>;
  if (reading || !data) return <p class={QUIET}>Reading the lines around it…</p>;
  return (
    <ol ref={list} class={AROUND} aria-label="The lines around it">
      {data.lines.map((each) => {
        const isThis = each.time === line.time && each.message === line.message;
        return (
          <li key={each.id} class={`${isThis ? "aa-this" : ""}${levelClass(each.level)}`}>
            <time class="tw:text-muted" dateTime={each.time}>
              {lineTime(each.time, now)}
            </time>
            <span class="tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">{each.message}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What the page can do with a line: ask for one of its fields, or hide the lines like it. */
export interface LineDoing {
  onTerm?: (name: string, value: string) => void;
  onHide?: (pattern: string) => void;
}

interface WholeLineProps extends LineDoing {
  line: PageLine;
  words: string[];
  /** Whether it's drawn on the page of its own request, which then isn't offered. */
  isFollowed?: boolean;
}

export function WholeLine({ line, words, isFollowed = false, onTerm, onHide }: WholeLineProps) {
  const [showsAround, setShowsAround] = useState(false);
  const run = runLink(line);
  const request = isFollowed ? "" : lineRequestPage(line);
  return (
    <div class={WHOLE}>
      <pre class={MESSAGE}>
        <Marked text={line.message} words={words} />
      </pre>
      {line.fields.length ? (
        <dl class={FIELDS}>
          {line.fields.map(([key, value]) => (
            <Fragment key={key}>
              <dt>{key}</dt>
              <dd>
                <Marked text={value} words={words} />
                {onTerm && isAskable(key, value) ? (
                  <button
                    type="button"
                    class={`${GHOST} tw:ml-2 tw:py-0! tw:px-1!`}
                    aria-label={`Only lines with ${key} ${value}`}
                    title={`Only lines with ${key}:${value}`}
                    onClick={() => onTerm(key, value)}
                  >
                    <Icon of={Filter} alone />
                  </button>
                ) : null}
              </dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      <div class={ACTIONS}>
        {request ? (
          <a class={GHOST} href={request}>
            <Icon of={Route} /> Follow this request
          </a>
        ) : null}
        <button type="button" class={GHOST} aria-expanded={showsAround} onClick={() => setShowsAround(!showsAround)}>
          <Icon of={ListPlus} />
          {showsAround ? "Hide the lines around it" : "Lines around it"}
        </button>
        {run ? (
          <a class={GHOST} href={run.href}>
            {run.label} <Icon of={ArrowRight} />
          </a>
        ) : null}
        <a class={GHOST} href={groupLinesPage([line.group])}>
          Only this log group
        </a>
        {onHide ? (
          <button type="button" class={GHOST} onClick={() => onHide(line.pattern)}>
            <Icon of={EyeOff} /> Hide lines like this
          </button>
        ) : null}
        <CopyButton text={line.message} label="Copy the line" />
        <span class={QUIET}>{`${line.group} · ${line.stream}`}</span>
      </div>
      {showsAround ? <Around line={line} /> : null}
    </div>
  );
}

interface LineRowProps extends LineDoing {
  line: PageLine;
  words: string[];
  colour: number;
  now: Date;
  onPoint?: ((line: PageLine | null) => void) | undefined;
}

function LineRow({ line, words, colour, now, onPoint, ...doing }: LineRowProps) {
  const [isOpen, setOpen] = useState(false);
  return (
    <li
      class={`${ITEM}${levelClass(line.level)}${isOpen ? " aa-open" : ""}`}
      onPointerEnter={() => onPoint?.(line)}
      onPointerLeave={() => onPoint?.(null)}
    >
      <button type="button" class={FACE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <time class="tw:text-muted tw:whitespace-nowrap" dateTime={line.time} title={new Date(line.time).toString()}>
          {lineTime(line.time, now)}
        </time>
        <span class={`tw:flex tw:items-center tw:gap-1.5 ${ONE_LINE}`} title={line.group}>
          <GroupDot place={colour} />
          <span class={ONE_LINE}>{line.label}</span>
        </span>
        <span class={LINE_LEVEL}>{line.level === PLATFORM ? "" : line.level}</span>
        <span class={`aa-lg-headline ${ONE_LINE}`}>
          <Marked text={line.headline} words={words} />
        </span>
      </button>
      {isOpen ? <WholeLine line={line} words={words} {...doing} /> : null}
    </li>
  );
}

interface LineListProps extends LineDoing {
  lines: PageLine[];
  words: string[];
  colours: Map<string, number>;
  /** Told of the line pointed at, and null on leaving it. */
  onPoint?: (line: PageLine | null) => void;
  /** Where a log group stops being whole, newest first. */
  marks?: ReadMark[];
}

const STEPS: Record<string, number> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 };

/** Moves the focus from one line's face to the next, the way the key says. */
function stepOnKey(event: KeyboardEvent): void {
  const step = STEPS[event.key];
  const here = event.target instanceof HTMLElement ? event.target.closest(".aa-lg-face") : null;
  if (!step || !here || event.ctrlKey || event.metaKey || event.altKey) return;
  const faces = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(".aa-lg-face")];
  const next = faces[faces.indexOf(here as HTMLElement) + step];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/** From here down, a busy log group's lines aren't all here. */
function MarkRow({ mark }: { mark: ReadMark }) {
  const words = mark.hasErrors ? "only its errors were read further back" : "nothing further back was read";
  return (
    <li class={MARK_ROW}>
      <span>{`${mark.label} wrote more than this: ${words}.`}</span>
      <a href={groupLinesPage([mark.group])}>Read it by itself</a>
    </li>
  );
}

export function LineList({ lines, words, colours, onPoint, marks = [], onTerm, onHide }: LineListProps) {
  const now = new Date();
  const doing: LineDoing = { ...(onTerm ? { onTerm } : {}), ...(onHide ? { onHide } : {}) };
  const isPast = (mark: ReadMark, line: PageLine | undefined) =>
    line !== undefined && Date.parse(line.time) < Date.parse(mark.time);
  return (
    <ol class={LIST} aria-label="Log lines, newest first" onKeyDown={stepOnKey}>
      {lines.map((line, index) => (
        <Fragment key={line.id}>
          {marks
            .filter((mark) => isPast(mark, line) && !isPast(mark, lines[index - 1]))
            .map((mark) => (
              <MarkRow key={mark.group} mark={mark} />
            ))}
          <LineRow
            line={line}
            words={words}
            colour={colours.get(line.group) ?? 0}
            now={now}
            onPoint={onPoint}
            {...doing}
          />
        </Fragment>
      ))}
    </ol>
  );
}

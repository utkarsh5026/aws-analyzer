/**
 * One plain value: in its type's colour, with the words searched for marked, characters that can't be seen written out (a
 * hidden one can make a name read as another), the date a number stands for, and a link when it names something in AWS.
 */

import { ArrowUpRight } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { filePage } from "../../lib/filePage";
import { arnPage, type Home } from "../../lib/links";
import { isNumeric } from "../../lib/payload/shape";
import type { Plain } from "../../lib/payload/types";
import { momentOf } from "../../lib/payload/words";
import { Icon } from "../Icon";
import { useReading } from "./reading";

const LONG_TEXT = 400;
const TEXT_SHOWN = 320;
const NUMBER_DIGITS = 12;
const S3_FILE = /^s3:\/\/[^/]+\/.+[^/]$/;
const UNSEEN = /([\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff])/;
export const MORE_BUTTON = [
  "tw:p-0 tw:border-0 tw:bg-transparent tw:text-ink tw:font-sans tw:text-[.82rem] tw:underline",
  "tw:[text-underline-offset:3px] tw:cursor-pointer tw:hover:text-accent-deep",
].join(" ");

/** Text with its invisible characters written out: '‹U+202E›'. */
function Seen({ text }: { text: string }) {
  if (!UNSEEN.test(text)) return <>{text}</>;
  return (
    <>
      {text.split(UNSEEN).map((part, at) =>
        UNSEEN.test(part) ? (
          <span key={at} class="tw:text-warn">
            {`‹U+${part.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}›`}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Text with each place that holds `words` marked. */
export function Marked({ text, words }: { text: string; words: string }) {
  if (!words) return <Seen text={text} />;
  const parts: ComponentChildren[] = [];
  const lower = text.toLowerCase();
  let at = 0;
  for (let found = lower.indexOf(words); found >= 0; found = lower.indexOf(words, at)) {
    parts.push(<Seen key={`${at}-text`} text={text.slice(at, found)} />);
    at = found + words.length;
    parts.push(
      <mark key={`${at}-mark`} class="tw:rounded-[2px] tw:bg-[var(--code-found)] tw:text-inherit">
        {text.slice(found, at)}
      </mark>,
    );
  }
  parts.push(<Seen key="rest" text={text.slice(at)} />);
  return <>{parts}</>;
}

function colourOf(value: Plain): string {
  if (value === null || typeof value === "boolean") return "tw:text-[var(--code-keyword)]";
  const isNumber = isNumeric(value) && String(value).length < NUMBER_DIGITS;
  return isNumber ? "tw:text-[var(--code-number)]" : "tw:text-[var(--code-string)]";
}

/** A value alone, in its colour; `most` cuts a long one, for a table's cell. */
export function Scalar({ value, most }: { value: Plain; most?: number }) {
  const { words } = useReading();
  if (value === "") return <span class="tw:text-muted">empty text</span>;
  const text = value === null ? "null" : String(value);
  const shown = most && text.length > most ? `${text.slice(0, most)}…` : text;
  return (
    <span class={colourOf(value)}>
      <Marked text={shown} words={words} />
    </span>
  );
}

/** The date an epoch number stands for, beside it. */
export function Moment({ value }: { value: Plain }) {
  const moment = momentOf(value);
  return moment ? <span class="tw:ml-3 tw:font-sans tw:text-[.8rem] tw:text-muted">{moment}</span> : null;
}

function placeOf(value: Plain, home: Home): string | null {
  if (typeof value !== "string") return null;
  if (S3_FILE.test(value)) return filePage(value);
  return value.startsWith("arn:") ? arnPage(value, home) : null;
}

function OpenLink({ value }: { value: Plain }) {
  const { home } = useReading();
  const place = placeOf(value, home);
  if (!place) return null;
  return (
    <a
      class="tw:ml-3 tw:font-sans tw:text-[.8rem] tw:whitespace-nowrap"
      href={place}
      onClick={(event) => event.stopPropagation()}
    >
      Open
      <Icon of={ArrowUpRight} size={12} />
    </a>
  );
}

function LongText({ text }: { text: string }) {
  const { words } = useReading();
  const [isWhole, setWhole] = useState(false);
  const toggle = (event: Event) => {
    event.stopPropagation();
    setWhole(!isWhole);
  };
  return (
    <>
      <span class="tw:text-[var(--code-string)]">
        <Marked text={isWhole ? text : `${text.slice(0, TEXT_SHOWN)}…`} words={words} />
      </span>{" "}
      <button type="button" class={MORE_BUTTON} onClick={toggle}>
        {isWhole ? "Show less" : `Show all ${text.length.toLocaleString("en-US")} characters`}
      </button>
    </>
  );
}

/** A value with what it means beside it. */
export function Value({ value }: { value: Plain }) {
  if (typeof value === "string" && value.length > LONG_TEXT) return <LongText text={value} />;
  return (
    <>
      <Scalar value={value} />
      <Moment value={value} />
      <OpenLink value={value} />
    </>
  );
}

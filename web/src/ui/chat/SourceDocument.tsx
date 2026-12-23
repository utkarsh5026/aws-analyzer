/**
 * A source's own file beside the answer, drawn from S3 as the S3 browser previews it (Previews.tsx) and open where the
 * passage is: a PDF at its page, a file the page draws itself (text, Markdown, a table, a Word file) with the
 * passage marked and scrolled to (markPassage.ts). The passage stays above it, to compare, with a number per source
 * of the turn to step through. The first byte of the file is read before it's shown, so one that's gone, archived or
 * not allowed says so in words rather than as an error inside the browser's PDF viewer.
 */

import { ChevronLeft, Download } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { firstPart, objectAddress } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { HitText } from "../../blocks/Bedrock";
import type { Source } from "../../blocks/bedrockTypes";
import { isInS3, type Marked, sourceName, whereOpened } from "../../lib/chat";
import { kindOf } from "../../lib/fileKinds";
import { fileFromUri } from "../../lib/folder";
import { isShownByBrowser, previewKind } from "../../lib/preview";
import { Icon } from "../Icon";
import { S3_READING, SPIN } from "../look";
import { FileIcon } from "../s3/FileIcon";
import { PagePreview } from "../s3/Previews";
import { clearPassage, markPassage } from "./markPassage";
import { LINK, OpenSource } from "./SidePanel";
import { Trouble } from "./Turn";

/** The panel's height: the file takes what the passage leaves of it, and scrolls inside its own box. */
const DOCUMENT = [
  "aa-chat-document tw:flex tw:flex-col tw:gap-3 tw:h-full tw:min-h-[460px] tw:py-3.5 tw:px-4",
  "tw:[&_.aa-pv:not(.aa-pv-full)]:flex-1 tw:[&_.aa-pv:not(.aa-pv-full)]:min-h-0",
  "tw:[&_.aa-pv:not(.aa-pv-full)>:last-child:not(img)]:flex-1",
  "tw:[&_.aa-pv:not(.aa-pv-full)>:last-child:not(img)]:min-h-0",
  "tw:[&_.aa-pv:not(.aa-pv-full)>:last-child:not(img)]:max-h-none",
  "tw:[&_.aa-pv:not(.aa-pv-full)>:last-child:not(img)]:overflow-auto",
].join(" ");
const BAR = "tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-1.5";
const STEP = [
  "aa-chat-document-step tw:grid tw:place-items-center tw:min-w-6 tw:h-6 tw:p-0 tw:border-0 tw:rounded-[5px]",
  "tw:bg-paper-2 tw:text-accent-deep tw:font-mono tw:text-[.74rem] tw:cursor-pointer tw:hover:bg-accent-soft",
  "tw:[&.aa-on]:bg-accent tw:[&.aa-on]:text-surface",
].join(" ");
const QUOTE = [
  "aa-chat-document-quote tw:m-0 tw:py-2 tw:px-3 tw:flex-none tw:max-h-28 tw:overflow-y-auto tw:rounded-lg tw:bg-paper-2",
  "tw:text-[.84rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-ink tw:[&_mark]:rounded-xs",
].join(" ");
const ICON_SIZE = 20;
/** Further into a file than the S3 browser previews, since the passage can be anywhere in it. */
const READ_BYTES = 2 * 1024 * 1024;

type Reach = { state: "reading" } | { state: "there"; entry: BrowsedEntry } | { state: "failed"; why: string };

/** The file as the previews take it, once S3 has let its first byte be read. */
function useFile(uri: string, again: number): Reach {
  const [reach, setReach] = useState<Reach>({ state: "reading" });
  useEffect(() => {
    let isCurrent = true;
    setReach({ state: "reading" });
    firstPart(uri, 1)
      .then(({ size }) => isCurrent && setReach({ state: "there", entry: { ...fileFromUri(uri), size } }))
      .catch((error) => isCurrent && setReach({ state: "failed", why: String(error?.message ?? error) }));
    return () => {
      isCurrent = false;
    };
  }, [uri, again]);
  return reach;
}

/** The file drawn, with the passage found in it each time it's drawn or another passage of it is picked. */
function OpenAtPassage({ entry, source }: { entry: BrowsedEntry; source: Source }) {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(0);
  const [marked, setMarked] = useState<Marked>(null);
  const passage = useMemo(() => source.parts.map((part) => part.text).join(""), [source.parts]);
  const onDrawn = useCallback(() => setDrawn((times) => times + 1), []);
  useEffect(() => {
    if (!drawn) return;
    const frame = requestAnimationFrame(() => box.current && setMarked(markPassage(box.current, passage)));
    return () => cancelAnimationFrame(frame);
  }, [drawn, passage]);
  useEffect(() => clearPassage, []);

  const kind = previewKind(entry.type, entry.name);
  const where = whereOpened(kind, source.page, marked);
  /** Its line keeps its place until the passage is looked for, so the file's box doesn't shrink after the scroll. */
  const isDrawnHere = kind !== "report" && !isShownByBrowser(kind);
  return (
    <>
      {where || isDrawnHere ? (
        <p class="aa-chat-document-where tw:m-0 tw:min-h-[1.5em] tw:text-[.84rem] tw:leading-[1.5]" role="status">
          {where}
        </p>
      ) : null}
      <div ref={box} class="tw:flex tw:flex-1 tw:flex-col tw:min-w-0 tw:min-h-0">
        <PagePreview entry={entry} again={0} aim={{ page: source.page, most: READ_BYTES, onDrawn }} />
      </div>
    </>
  );
}

interface DocumentProps {
  source: Source;
  /** Every source of the turn, to step through the ones in S3. */
  sources: Source[];
  onPick: (number: number) => void;
  onPassages: () => void;
}

export function SourceDocument({ source, sources, onPick, onPassages }: DocumentProps) {
  const [again, setAgain] = useState(0);
  const reach = useFile(source.uri, again);
  const inS3 = sources.filter((each) => isInS3(each.uri));
  return (
    <div class={DOCUMENT}>
      <div class={BAR}>
        <button type="button" class={LINK} onClick={onPassages}>
          <Icon of={ChevronLeft} size={14} />
          All passages
        </button>
        <nav class="tw:ml-auto tw:flex tw:flex-wrap tw:gap-1" aria-label="Sources of this answer">
          {inS3.map((each) => (
            <button
              key={each.number}
              type="button"
              class={`${STEP}${each.number === source.number ? " aa-on" : ""}`}
              aria-pressed={each.number === source.number}
              title={sourceName(each)}
              onClick={() => onPick(each.number)}
            >
              {each.number}
            </button>
          ))}
        </nav>
      </div>
      <div class={BAR}>
        <h3
          class="tw:flex tw:items-center tw:gap-2 tw:m-0 tw:min-w-0 tw:text-[.95rem] tw:font-semibold"
          title={source.uri}
        >
          <FileIcon kind={kindOf(fileFromUri(source.uri))} size={ICON_SIZE} />
          <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{sourceName(source)}</span>
        </h3>
        <span class="tw:ml-auto tw:flex tw:items-center tw:gap-4">
          <OpenSource uri={source.uri} />
          <a class={LINK} href={objectAddress(source.uri, true)} download={source.name}>
            <Icon of={Download} size={14} />
            Download
          </a>
        </span>
      </div>
      <blockquote class={QUOTE} aria-label="The passage">
        <HitText parts={source.parts} />
      </blockquote>
      {reach.state === "reading" ? (
        <p class={S3_READING} role="status">
          <span class={SPIN} aria-hidden="true" />
          {`Opening ${source.name}…`}
        </p>
      ) : null}
      {reach.state === "failed" ? (
        <Trouble onRetry={() => setAgain(again + 1)}>{`Couldn't open the file. ${reach.why}`}</Trouble>
      ) : null}
      {reach.state === "there" ? <OpenAtPassage key={source.uri} entry={reach.entry} source={source} /> : null}
    </div>
  );
}

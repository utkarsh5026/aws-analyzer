/**
 * What opens beside the Chat page's conversation, one thing at a time: a turn's sources, each passage whole with the
 * question's words marked and the one picked in view, or its file itself (SourceDocument.tsx), or the settings. Closed until it's asked for, so an answer has
 * the page's width; ✕ or Esc closes it.
 */

import { ExternalLink, FileSearch, FolderOpen, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { HitText } from "../../blocks/Bedrock";
import { safeHref } from "../../blocks/bedrockParts";
import type { Source } from "../../blocks/bedrockTypes";
import { isInS3, sourceName } from "../../lib/chat";
import { browseRoute, parentUri } from "../../lib/folder";
import { openInNewTab } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useEscape } from "../useEscape";

const PANEL = [
  "aa-chat-side tw:sticky tw:top-[calc(var(--chat-top)_+_68px)] tw:flex tw:flex-col tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--chat-top)_-_88px)] tw:border tw:border-line tw:rounded-2xl tw:bg-surface",
  "tw:[&:has(.aa-pv-full)]:z-60 tw:overflow-hidden tw:motion-safe:[animation:aa-rise_.25s_cubic-bezier(.2,.8,.2,1)_backwards]",
  "tw:[&:has(.aa-chat-document)]:h-[calc(100vh_-_var(--chat-top)_-_88px)]",
].join(" ");
const HEAD = [
  "aa-chat-side-head tw:flex tw:items-center tw:gap-2 tw:py-2.5 tw:pl-4 tw:pr-2.5 tw:border-b tw:border-line",
  "tw:[&_h2]:m-0 tw:[&_h2]:text-[.95rem] tw:[&_h2]:font-semibold",
].join(" ");
const CLOSE = [
  "aa-chat-side-close tw:grid tw:place-items-center tw:w-7.5 tw:h-7.5 tw:p-0 tw:border-0 tw:rounded-lg",
  "tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink",
].join(" ");
const SOURCE = [
  "aa-chat-passage tw:py-3.5 tw:px-4 tw:[&+&]:border-t tw:[&+&]:border-line",
  "tw:[&.aa-on]:bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))]",
].join(" ");
const NAME = "tw:flex tw:items-baseline tw:gap-2 tw:m-0 tw:mb-2 tw:text-[.9rem] tw:font-semibold";
const NUMBER = "tw:flex-none tw:font-mono tw:text-[.74rem] tw:font-medium tw:text-accent-deep";
const TEXT = [
  "aa-chat-passage-text tw:m-0 tw:text-[.88rem] tw:leading-[1.65] tw:whitespace-pre-wrap",
  "tw:[overflow-wrap:anywhere] tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-ink tw:[&_mark]:rounded-xs",
].join(" ");
const FOOT = "tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-1 tw:mt-2.5 tw:text-[.8rem]";
export const LINK = [
  "tw:inline-flex tw:items-center tw:p-0 tw:border-0 tw:[background:none] tw:font-sans tw:text-[.8rem]",
  "tw:text-accent tw:no-underline tw:cursor-pointer tw:hover:underline",
].join(" ");
const DETAILS = [
  "tw:w-full tw:text-muted tw:[&_summary]:cursor-pointer tw:[&_summary:hover]:text-ink",
  "tw:[&_dl]:grid tw:[&_dl]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] tw:[&_dl]:gap-x-3 tw:[&_dl]:gap-y-1",
  "tw:[&_dl]:mt-2 tw:[&_dl]:mb-0 tw:[&_dl]:text-[.76rem] tw:[&_div]:contents tw:[&_dt]:font-mono",
  "tw:[&_dt]:[overflow-wrap:anywhere] tw:[&_dd]:m-0 tw:[&_dd]:text-ink tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");

/** A preview over the whole page takes Esc first: the next one closes the panel. */
function isFullScreen(): boolean {
  return document.querySelector(".aa-pv-full") !== null;
}

export function SidePanel({
  title,
  actions,
  onClose,
  children,
}: {
  title: string;
  actions?: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
}) {
  useEscape(() => {
    if (!isFullScreen()) onClose();
  });
  return (
    <aside class={PANEL} aria-label={title}>
      <div class={HEAD}>
        <h2>{title}</h2>
        <span class="tw:ml-auto tw:flex tw:items-center tw:gap-1.5">
          {actions}
          <button type="button" class={CLOSE} aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}>
            <Icon of={X} alone />
          </button>
        </span>
      </div>
      <div class="aa-chat-side-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:[overscroll-behavior:contain]">
        {children}
      </div>
    </aside>
  );
}

/** Where else a source opens: its file in the page's S3 browser, or the web page it is. */
export function OpenSource({ uri }: { uri: string }) {
  if (isInS3(uri)) {
    return (
      <button type="button" class={LINK} onClick={() => openInNewTab(browseRoute({ uri: parentUri(uri), file: uri }))}>
        <Icon of={FolderOpen} size={14} />
        Open in S3
      </button>
    );
  }
  const href = safeHref(uri);
  if (!href) return null;
  return (
    <a class={LINK} href={href} target="_blank" rel="noopener noreferrer">
      <Icon of={ExternalLink} size={14} />
      Open the page
    </a>
  );
}

interface PassageProps {
  source: Source;
  isPicked: boolean;
  onDocument: (number: number) => void;
}

function Passage({ source, isPicked, onDocument }: PassageProps) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isPicked) box.current?.scrollIntoView({ block: "nearest" });
  }, [isPicked]);
  return (
    <section ref={box} class={`${SOURCE}${isPicked ? " aa-on" : ""}`}>
      <h3 class={NAME}>
        <span class={NUMBER}>{source.number}</span>
        <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{sourceName(source)}</span>
      </h3>
      <p class={TEXT}>
        <HitText parts={source.parts} />
      </p>
      <div class={FOOT}>
        {isInS3(source.uri) ? (
          <button
            type="button"
            class={`${GHOST} tw:inline-flex tw:items-center`}
            title={`Open ${source.name} here, at this passage`}
            onClick={() => onDocument(source.number)}
          >
            <Icon of={FileSearch} size={14} />
            See it in the document
          </button>
        ) : null}
        <OpenSource uri={source.uri} />
        {source.metadata.length ? (
          <details class={DETAILS}>
            <summary>Metadata</summary>
            <dl>
              {source.metadata.map((line) => (
                <div key={line.key}>
                  <dt>{line.key}</dt>
                  <dd>{line.value}</dd>
                </div>
              ))}
            </dl>
            {source.no_own_metadata ? <p class="tw:mt-2 tw:mb-0">{source.no_own_metadata}</p> : null}
          </details>
        ) : null}
      </div>
    </section>
  );
}

/** A turn's passages, whole; the one picked is tinted and scrolled to. */
export function Passages({
  sources,
  picked,
  onDocument,
}: {
  sources: Source[];
  picked: number;
  onDocument: (number: number) => void;
}) {
  return (
    <>
      {sources.map((source) => (
        <Passage key={source.number} source={source} isPicked={source.number === picked} onDocument={onDocument} />
      ))}
    </>
  );
}

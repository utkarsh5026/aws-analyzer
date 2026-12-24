/**
 * The file picked in the list, beside it: its name with ‹ › ✕ and a button that opens it in a tab of its own
 * (FilePage.tsx), then the looks at it (FileLooks.tsx): Preview, Details, Versions and Share link.
 */

import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { BrowsedEntry, Service } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { type FileLook, filePage } from "../../lib/filePage";
import { humanSize } from "../../lib/progress";
import { openInNewTab } from "../../state";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { GHOST, QUIET } from "../look";
import { useMinuteClock } from "../useClock";
import { FileIcon } from "./FileIcon";
import { FileLooks } from "./FileLooks";

const S3_PANEL = [
  "aa-s3-panel tw:[container:aa-s3-panel_/_inline-size] tw:sticky tw:top-17.5 tw:flex tw:flex-col",
  "tw:gap-2.5 tw:min-w-0 tw:max-h-[calc(100vh_-_90px)] tw:py-3.5 tw:px-4 tw:overflow-auto tw:border",
  "tw:border-line tw:rounded-xl tw:bg-paper tw:[box-shadow:var(--shadow)]",
  "tw:[@media(max-width:1100px)]:static tw:[@media(max-width:1100px)]:max-h-none",
  "tw:[&:has(.aa-pv-full)]:z-60",
].join(" ");
const S3_PANEL_NAME = [
  "aa-s3-panel-name tw:flex-1 tw:min-w-0 tw:[&_p]:m-0 tw:[&_p]:overflow-hidden tw:[&_p]:text-ellipsis",
  "tw:[&_p]:whitespace-nowrap tw:[&_p:first-child]:[font:600_.95rem_var(--mono)]",
].join(" ");
const PANEL_ICON_SIZE = 20;

/** A file's size and how long ago it changed, as far as they're known: '4.1 MB · 3h ago'. */
export function useFileFacts(entry: BrowsedEntry): string {
  const now = useMinuteClock();
  const size = entry.size === null ? "" : humanSize(entry.size);
  return [size, changedAgo(entry.modified, now)].filter(Boolean).join(" · ");
}

interface PanelProps {
  entry: BrowsedEntry;
  /** The service whose page this is (the browser is S3's). */
  service: Service;
  previous: string;
  next: string;
  close: string;
}

export function FilePanel({ entry, service, previous, next, close }: PanelProps) {
  const [look, setLook] = useState<FileLook>("page");
  const facts = useFileFacts(entry);

  return (
    <aside class={S3_PANEL} aria-label={`The file ${entry.name}`}>
      <div class="aa-s3-panel-head tw:flex tw:items-center tw:gap-2.5">
        <FileIcon kind={kindOf(entry)} size={PANEL_ICON_SIZE} />
        <div class={S3_PANEL_NAME}>
          <p title={entry.name}>{entry.name}</p>
          <p class={QUIET}>{facts}</p>
        </div>
        <nav class="aa-s3-steps tw:flex tw:flex-none tw:gap-1" aria-label="Other files">
          <button
            type="button"
            class={GHOST}
            onClick={() => openInNewTab(filePage(entry.uri, look))}
            title="Open in new tab"
            aria-label="Open in new tab"
          >
            <Icon of={ExternalLink} alone />
          </button>
          <MaybeLink href={previous} label=<Icon of={ChevronLeft} alone /> title="The file before" />
          <MaybeLink href={next} label=<Icon of={ChevronRight} alone /> title="The file after" />
          <MaybeLink href={close} label=<Icon of={X} alone /> title="Close" />
        </nav>
      </div>
      <FileLooks entry={entry} service={service} look={look} onLook={setLook} />
    </aside>
  );
}

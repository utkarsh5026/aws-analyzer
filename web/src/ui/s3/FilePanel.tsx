/**
 * The file picked in the list, beside it: its name with ‹ › ✕, then a tab strip with Read again and Download, and four tabs: Preview, drawn in the page from its bytes (Previews.tsx: a
 * table's first rows, JSON as a tree, a picture, a video...; a file it can't draw says so, with a download), and
 * Details (FileDetails.tsx): what the listing says at once, then what S3 says about it, in plain words. Read again
 * reads the tab afresh; Download saves the file. Versions is history()'s report. Share link (ShareLink.tsx) signs a link and says how long it really
 * works. An archived file isn't read: it says it needs a restore first.
 */

import type { LucideIcon } from "lucide-preact";
import { ChevronLeft, ChevronRight, Download, Eye, History, Info, Link2, RotateCw, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Service } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { pageForCall } from "../../lib/pages";
import { humanSize } from "../../lib/progress";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { GHOST, QUIET } from "../look";
import { ReportTab } from "../ReportTab";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useMinuteClock } from "../useClock";
import { FileDetails } from "./FileDetails";
import { FileIcon } from "./FileIcon";
import { PagePreview } from "./Previews";
import { ShareLink } from "./ShareLink";

const S3_COLD_NOTE = [
  "aa-s3-cold-note tw:m-0 tw:py-2.5 tw:px-3.5 tw:border tw:border-line tw:rounded-[9px] tw:bg-surface",
  "tw:text-[.88rem] tw:[&_a]:text-accent tw:[&_button]:p-0 tw:[&_button]:border-0",
  "tw:[&_button]:[background:none] tw:[&_button]:text-accent tw:[&_button]:[font:inherit]",
  "tw:[&_button]:cursor-pointer tw:[&_button]:underline",
].join(" ");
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
const S3_PANEL_BAR = [
  "aa-s3-panel-bar tw:flex tw:items-center tw:gap-1 tw:my-0 tw:-mx-4 tw:py-0 tw:px-4 tw:border-b",
  "tw:border-b-line",
].join(" ");
const S3_PANEL_TABS = [
  "aa-s3-panel-tabs tw:flex tw:flex-1 tw:gap-4.5 tw:[align-self:stretch] tw:[&_button]:-mb-[1px]",
  "tw:[&_button]:pt-1.5 tw:[&_button]:px-0 tw:[&_button]:pb-2 tw:[&_button]:border-0",
  "tw:[&_button]:border-b-2 tw:[&_button]:border-b-transparent tw:[&_button]:[background:none]",
  "tw:[&_button]:text-muted tw:[&_button]:text-[.86rem] tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:text-ink tw:[&_button.aa-on]:border-b-accent tw:[&_button.aa-on]:text-ink",
  "tw:[&_button.aa-on]:font-semibold",
].join(" ");
const S3_ICON = [
  "aa-s3-icon tw:justify-center tw:w-8 tw:[&:is(html_*)]:[&]:p-0 tw:[.aa-s3-panel-bar_&]:w-7",
  "tw:[.aa-s3-panel-bar_&]:h-7 tw:[.aa-s3-panel-bar_&]:p-0 tw:[.aa-s3-panel-bar_&]:inline-flex",
  "tw:[.aa-s3-panel-bar_&]:items-center tw:[.aa-s3-panel-bar_&]:justify-center",
  "tw:[.aa-s3-panel-bar_&:is(html_*)]:border-transparent tw:[.aa-s3-panel-bar_&]:[background:none]",
  "tw:[.aa-s3-panel-bar_&:hover]:border-line-2",
].join(" ");

export type Look = "page" | "head" | "history" | "share";

interface LookTab {
  look: Look;
  label: string;
  icon: LucideIcon;
  about: string;
  shows: string[];
  reads: string;
}

const LOOKS: LookTab[] = [
  {
    look: "page",
    label: "Preview",
    icon: Eye,
    about: "What's in the file, drawn here from its bytes.",
    shows: [
      "A table's first rows, JSON as a tree",
      "Pictures, sound, video, PDFs and Word files",
      "Copy and Full screen",
    ],
    reads: "the file from S3 (a Parquet file a part at a time)",
  },
  {
    look: "head",
    label: "Details",
    icon: Info,
    about: "What S3 knows about it, in plain words.",
    shows: ["Storage class, encryption and versions", "Its metadata and tags", "Code to read it from Python"],
    reads: "S3's headers for it, not its bytes",
  },
  {
    look: "history",
    label: "Versions",
    icon: History,
    about: "What did this file look like before, and who deleted it when?",
    shows: ["Every version S3 kept, newest first", "When each was written or deleted", "The call that brings one back"],
    reads: "S3's list of the file's versions, not their bytes",
  },
  {
    look: "share",
    label: "Share link",
    icon: Link2,
    about: "A link anyone can open, and how long it really works.",
    shows: [
      "The real end time, not just the one asked",
      "Each length's real lifetime",
      "The CLI line for a longer one",
    ],
    reads: "nothing from S3: the link is signed here",
  },
];

function LookButton({ each, isOn, pick }: { each: LookTab; isOn: boolean; pick: () => void }) {
  const card: TipCard = {
    title: each.label,
    icon: each.icon,
    badge: isOn ? "Showing" : undefined,
    about: each.about,
    shows: each.shows,
    reads: each.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <button
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          type="button"
          role="tab"
          class={isOn ? "aa-on" : ""}
          aria-selected={isOn}
          onClick={pick}
        >
          {each.label}
        </button>
      )}
    </WithTip>
  );
}

const PANEL_ICON_SIZE = 20;

function Archived({ entry, showDetails }: { entry: BrowsedEntry; showDetails: () => void }) {
  const storage = entry.storage_class.replaceAll("_", " ").toLowerCase();
  return (
    <p class={S3_COLD_NOTE}>
      {`${entry.name} is in ${storage}, so S3 can't read it until it's restored (it stays read-only here). `}
      <button type="button" class="aa-link" onClick={showDetails}>
        Its details
      </button>
      {" say how it's stored and whether a restore is on its way."}
    </p>
  );
}

interface PartProps {
  look: Look;
  entry: BrowsedEntry;
  service: Service;
  again: number;
  showDetails: () => void;
}

function FileHistory({ service, uri }: { service: Service; uri: string }) {
  const command = service.commands.find((each) => each.name === "history");
  if (!command) return <p class={QUIET}>The page doesn't offer history(), which draws a file's versions.</p>;
  return (
    <ReportTab
      service={service}
      command={command}
      formTexts={{ uri }}
      pageFor={(action) => pageForCall(service.key, action)}
    />
  );
}

function PanelPart({ look, entry, service, again, showDetails }: PartProps) {
  if (look === "head") return <FileDetails entry={entry} again={again} />;
  if (look === "history") return <FileHistory key={entry.uri} service={service} uri={entry.uri} />;
  if (look === "share") return <ShareLink key={`${entry.uri}|${again}`} entry={entry} />;
  if (entry.archived) return <Archived entry={entry} showDetails={showDetails} />;
  return <PagePreview entry={entry} again={again} />;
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
  const [look, setLook] = useState<Look>("page");
  const [again, setAgain] = useState(0);
  const now = useMinuteClock();
  const facts = [entry.size === null ? "" : humanSize(entry.size), changedAgo(entry.modified, now)].filter(Boolean);
  const readAgain = () => setAgain(again + 1);

  return (
    <aside class={S3_PANEL} aria-label={`The file ${entry.name}`}>
      <div class="aa-s3-panel-head tw:flex tw:items-center tw:gap-2.5">
        <FileIcon kind={kindOf(entry)} size={PANEL_ICON_SIZE} />
        <div class={S3_PANEL_NAME}>
          <p title={entry.name}>{entry.name}</p>
          <p class={QUIET}>{facts.join(" · ")}</p>
        </div>
        <nav class="aa-s3-steps tw:flex tw:flex-none tw:gap-1" aria-label="Other files">
          <MaybeLink href={previous} label=<Icon of={ChevronLeft} alone /> title="The file before" />
          <MaybeLink href={next} label=<Icon of={ChevronRight} alone /> title="The file after" />
          <MaybeLink href={close} label=<Icon of={X} alone /> title="Close" />
        </nav>
      </div>
      <div class={S3_PANEL_BAR}>
        <div class={S3_PANEL_TABS} role="tablist" aria-label="What to show">
          {LOOKS.map((each) => (
            <LookButton key={each.look} each={each} isOn={each.look === look} pick={() => setLook(each.look)} />
          ))}
        </div>
        <button
          type="button"
          class={`${GHOST} ${S3_ICON}`}
          onClick={readAgain}
          title="Read it again"
          aria-label="Read it again"
        >
          <Icon of={RotateCw} alone />
        </button>
        <a
          class={`${GHOST} ${S3_ICON}`}
          href={objectAddress(entry.uri, true)}
          download={entry.name}
          title="Download"
          aria-label="Download"
        >
          <Icon of={Download} alone />
        </a>
      </div>
      <PanelPart look={look} entry={entry} service={service} again={again} showDetails={() => setLook("head")} />
    </aside>
  );
}

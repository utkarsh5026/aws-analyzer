/**
 * The four looks at an S3 file, under one strip with Read again and Download, for the panel beside the list
 * (FilePanel.tsx) and the file's own page (FilePage.tsx): Preview, drawn in the page from its bytes (Previews.tsx: a
 * table's first rows, JSON as a tree, a picture, a video...; a file it can't draw says so, with a download), and
 * Details (FileDetails.tsx): what the listing says at once, then what S3 says about it, in plain words. Read again
 * reads the look afresh; Download saves the file. Versions is history()'s report. Share link (ShareLink.tsx) signs a
 * link and says how long it really works. An archived file isn't read: it says it needs a restore first.
 */

import type { LucideIcon } from "lucide-preact";
import { Code2, Download, Eye, History, Info, Link2, RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Service } from "../../api/types";
import { isTextFile } from "../../lib/editorThings";
import type { FileLook } from "../../lib/filePage";
import { pageForCall } from "../../lib/pages";
import { openS3InEditor } from "../editor/useS3Texts";
import { Icon } from "../Icon";
import { GHOST, QUIET } from "../look";
import { ReportTab } from "../ReportTab";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { FileDetails } from "./FileDetails";
import { PagePreview } from "./Previews";
import { ShareLink } from "./ShareLink";

const S3_COLD_NOTE = [
  "aa-s3-cold-note tw:m-0 tw:py-2.5 tw:px-3.5 tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:text-[.88rem] tw:[&_a]:text-accent tw:[&_button]:p-0 tw:[&_button]:border-0",
  "tw:[&_button]:[background:none] tw:[&_button]:text-accent tw:[&_button]:[font:inherit]",
  "tw:[&_button]:cursor-pointer tw:[&_button]:underline",
].join(" ");
const S3_PANEL_BAR = [
  "aa-s3-panel-bar tw:flex tw:items-center tw:gap-1 tw:my-0 tw:-mx-4 tw:py-0 tw:px-4 tw:border-b",
  "tw:border-b-line tw:[.aa-s3-file_&]:mx-0 tw:[.aa-s3-file_&]:px-0",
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

interface LookTab {
  look: FileLook;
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
  look: FileLook;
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

interface LooksProps {
  entry: BrowsedEntry;
  /** The service whose page this is (the browser is S3's). */
  service: Service;
  look: FileLook;
  onLook: (look: FileLook) => void;
  /** Read again was pressed: what's around the looks may want reading again too. */
  onReadAgain?: () => void;
}

/** The strip of looks, then the one picked. */
export function FileLooks({ entry, service, look, onLook, onReadAgain }: LooksProps) {
  const [again, setAgain] = useState(0);
  const readAgain = () => {
    setAgain(again + 1);
    onReadAgain?.();
  };
  return (
    <>
      <div class={S3_PANEL_BAR}>
        <div class={S3_PANEL_TABS} role="tablist" aria-label="What to show">
          {LOOKS.map((each) => (
            <LookButton key={each.look} each={each} isOn={each.look === look} pick={() => onLook(each.look)} />
          ))}
        </div>
        {isTextFile(entry.name) && !entry.archived ? (
          <button
            type="button"
            class={`${GHOST} ${S3_ICON}`}
            onClick={() => openS3InEditor(entry.uri)}
            title="Open in the code editor"
            aria-label="Open in the code editor"
          >
            <Icon of={Code2} alone />
          </button>
        ) : null}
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
      <PanelPart look={look} entry={entry} service={service} again={again} showDetails={() => onLook("head")} />
    </>
  );
}

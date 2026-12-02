/**
 * The file picked in the list, beside it: its name with ‹ › ✕, then a tab strip with Read again and Download, and three tabs: Preview, drawn in the page from its bytes (Previews.tsx: a
 * table's first rows, JSON as a tree, a picture, a video...; a file it can't draw says so, with a download), and
 * Details (FileDetails.tsx): what the listing says at once, then what S3 says about it, in plain words. Read again
 * reads the tab afresh; Download saves the file. Share link (ShareLink.tsx) signs a link and says how long it really
 * works. An archived file isn't read: it says it needs a restore first.
 */

import type { LucideIcon } from "lucide-preact";
import { ChevronLeft, ChevronRight, Download, Eye, Info, Link2, RotateCw, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Service } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { FileDetails } from "./FileDetails";
import { FileIcon } from "./FileIcon";
import { PagePreview } from "./Previews";
import { ShareLink } from "./ShareLink";

export type Look = "page" | "head" | "share";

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
    <p class="aa-s3-cold-note">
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
  again: number;
  showDetails: () => void;
}

function PanelPart({ look, entry, again, showDetails }: PartProps) {
  if (look === "head") return <FileDetails entry={entry} again={again} />;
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

export function FilePanel({ entry, previous, next, close }: PanelProps) {
  const [look, setLook] = useState<Look>("page");
  const [again, setAgain] = useState(0);
  const facts = [entry.size === null ? "" : humanSize(entry.size), changedAgo(entry.modified)].filter(Boolean);
  const readAgain = () => setAgain(again + 1);

  return (
    <aside class="aa-s3-panel" aria-label={`The file ${entry.name}`}>
      <div class="aa-s3-panel-head">
        <FileIcon kind={kindOf(entry)} size={PANEL_ICON_SIZE} />
        <div class="aa-s3-panel-name">
          <p title={entry.name}>{entry.name}</p>
          <p class="aa-quiet">{facts.join(" · ")}</p>
        </div>
        <nav class="aa-s3-steps" aria-label="Other files">
          <MaybeLink href={previous} label=<Icon of={ChevronLeft} alone /> title="The file before" />
          <MaybeLink href={next} label=<Icon of={ChevronRight} alone /> title="The file after" />
          <MaybeLink href={close} label=<Icon of={X} alone /> title="Close" />
        </nav>
      </div>
      <div class="aa-s3-panel-bar">
        <div class="aa-s3-panel-tabs" role="tablist" aria-label="What to show">
          {LOOKS.map((each) => (
            <LookButton key={each.look} each={each} isOn={each.look === look} pick={() => setLook(each.look)} />
          ))}
        </div>
        <button
          type="button"
          class="aa-ghost aa-s3-icon"
          onClick={readAgain}
          title="Read it again"
          aria-label="Read it again"
        >
          <Icon of={RotateCw} alone />
        </button>
        <a
          class="aa-ghost aa-s3-icon"
          href={objectAddress(entry.uri, true)}
          download={entry.name}
          title="Download"
          aria-label="Download"
        >
          <Icon of={Download} alone />
        </a>
      </div>
      <PanelPart look={look} entry={entry} again={again} showDetails={() => setLook("head")} />
    </aside>
  );
}

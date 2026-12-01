/**
 * The file picked in the list, beside it, under one line of its name and tools, in two tabs: Preview, drawn in the page from its bytes (Previews.tsx: a
 * table's first rows, JSON as a tree, a picture, a video...; a file it can't draw says so, with a download), and
 * Details (FileDetails.tsx): what the listing says at once, then what S3 says about it, in plain words. Read again
 * reads the tab afresh; Download saves the file. An archived file isn't read: it says it needs a restore first.
 */

import { ChevronLeft, ChevronRight, Download, RotateCw, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Service } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { FileDetails } from "./FileDetails";
import { FileIcon } from "./FileIcon";
import { PagePreview } from "./Previews";

export type Look = "page" | "head";

const LOOKS: { look: Look; label: string }[] = [
  { look: "page", label: "Preview" },
  { look: "head", label: "Details" },
];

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
        <div class="aa-s3-panel-tools">
          <fieldset class="aa-seg" aria-label="What to show">
            {LOOKS.map((each) => (
              <button
                key={each.look}
                type="button"
                class={each.look === look ? "aa-on" : ""}
                aria-pressed={each.look === look}
                onClick={() => setLook(each.look)}
              >
                {each.label}
              </button>
            ))}
          </fieldset>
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
          <nav class="aa-s3-steps" aria-label="Other files">
            <MaybeLink href={previous} label=<Icon of={ChevronLeft} alone /> title="The file before" />
            <MaybeLink href={next} label=<Icon of={ChevronRight} alone /> title="The file after" />
            <MaybeLink href={close} label=<Icon of={X} alone /> title="Close" />
          </nav>
        </div>
      </div>
      <PanelPart look={look} entry={entry} again={again} showDetails={() => setLook("head")} />
    </aside>
  );
}

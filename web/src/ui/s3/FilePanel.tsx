/**
 * The file picked in the list, beside it: its preview drawn in the page (Previews.tsx: a table's first rows, JSON as a
 * tree, a picture, a video...), the notebook's preview() report ("As in a notebook", the preview itself for a file
 * the page can't read), or its details (head(): its headers, tags and how it's stored), each read when it's first
 * shown and kept, so ‹ › stepping back through the files shows them at once; ⬇ Download saves it. An archived file
 * isn't read: it says it needs a restore first.
 */

import { ChevronLeft, ChevronRight, Download, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Report, Service } from "../../api/types";
import type { Action } from "../../blocks/types";
import { startJob } from "../../jobs";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { runs } from "../../state";
import { MaybeLink } from "../bits";
import { Icon } from "../Icon";
import { ReportBox } from "../Result";
import { FileIcon } from "./FileIcon";
import { hasPagePreview, PagePreview } from "./Previews";

export type Look = "page" | "preview" | "head";

const LOOKS: { look: Look; label: string }[] = [
  { look: "page", label: "Preview" },
  { look: "preview", label: "As in a notebook" },
  { look: "head", label: "Details" },
];
const READ_BY_PAGE: Look[] = ["page", "preview", "head"];
const READ_BY_REPORT: Look[] = ["page", "head"];

const PANEL_ICON_SIZE = 24;

const kept = new Map<string, Report>();

type Reading = { state: "reading" } | { state: "read"; report: Report } | { state: "failed"; message: string };

function keyOf(look: Look, uri: string): string {
  return `${look} ${uri}`;
}

async function readLook(look: Look, uri: string): Promise<Report> {
  const key = keyOf(look, uri);
  const known = kept.get(key);
  if (known) return known;
  const report = await api<Report>("api/run", { service: "s3", command: look, arguments: { uri } });
  kept.set(key, report);
  return report;
}

/** Runs a report's next step as a job, then moves to its command's page, which picks the job up. */
async function runStep(action: Action) {
  const job = await startJob({ service: "s3", call: action.call });
  runs.handedOver = { target: job.target, id: job.id };
  location.hash = job.target;
}

function useReading(look: Look, uri: string, again: number): Reading {
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  useEffect(() => {
    let isCurrent = true;
    setReading({ state: "reading" });
    readLook(look, uri)
      .then((report) => isCurrent && setReading({ state: "read", report }))
      .catch((error) => isCurrent && setReading({ state: "failed", message: String(error?.message ?? error) }));
    return () => {
      isCurrent = false;
    };
  }, [look, uri, again]);
  return reading;
}

function Reported({ reading, service, name }: { reading: Reading; service: Service; name: string }) {
  if (reading.state === "reading") {
    return (
      <p class="aa-s3-reading" role="status">
        <span class="aa-spin" aria-hidden="true" />
        {`Reading ${name}…`}
      </p>
    );
  }
  if (reading.state === "failed") return <p class="aa-status aa-bad">{`Couldn't read ${name}: ${reading.message}`}</p>;
  return <ReportBox report={reading.report} waiting={false} service={service} onAction={runStep} />;
}

function Archived({ entry }: { entry: BrowsedEntry }) {
  const storage = entry.storage_class.replaceAll("_", " ").toLowerCase();
  return (
    <p class="aa-s3-cold-note">
      {`${entry.name} is in ${storage}, so S3 can't read it until it's restored (it stays read-only here). `}
      <a href={routeFor("s3", "head", { uri: entry.uri, run: "1" })}>See its details</a>
      {" for how it's stored and whether a restore is on its way."}
    </p>
  );
}

interface ReportPartProps {
  look: Look;
  entry: BrowsedEntry;
  service: Service;
  again: number;
}

function ReportPart({ look, entry, service, again }: ReportPartProps) {
  const reading = useReading(look, entry.uri, again);
  return <Reported reading={reading} service={service} name={entry.name} />;
}

function PanelReport({ look, entry, service, again }: ReportPartProps) {
  if (look !== "page") return <ReportPart look={look} entry={entry} service={service} again={again} />;
  if (hasPagePreview(entry)) return <PagePreview entry={entry} again={again} />;
  return <ReportPart look="preview" entry={entry} service={service} again={again} />;
}

interface PanelProps {
  entry: BrowsedEntry;
  service: Service;
  previous: string;
  next: string;
  close: string;
}

export function FilePanel({ entry, service, previous, next, close }: PanelProps) {
  const [chosen, setLook] = useState<Look>("page");
  const [again, setAgain] = useState(0);
  const offered = hasPagePreview(entry) ? READ_BY_PAGE : READ_BY_REPORT;
  const looks = LOOKS.filter((each) => offered.includes(each.look));
  const look = offered.includes(chosen) ? chosen : "page";
  const isReadable = !entry.archived || look === "head";
  const facts = [entry.size === null ? "" : humanSize(entry.size), changedAgo(entry.modified)].filter(Boolean);
  const readAgain = () => {
    kept.delete(keyOf(look === "page" ? "preview" : look, entry.uri));
    setAgain(again + 1);
  };

  return (
    <aside class="aa-s3-panel" aria-label={`The file ${entry.name}`}>
      <div class="aa-s3-panel-head">
        <FileIcon kind={kindOf(entry)} size={PANEL_ICON_SIZE} />
        <div class="aa-s3-panel-name">
          <p>{entry.name}</p>
          <p class="aa-quiet">{facts.join(" · ")}</p>
        </div>
        <nav class="aa-s3-steps" aria-label="Other files">
          <MaybeLink href={previous} label=<Icon of={ChevronLeft} alone /> title="The file before" />
          <MaybeLink href={next} label=<Icon of={ChevronRight} alone /> title="The file after" />
          <MaybeLink href={close} label=<Icon of={X} alone /> title="Close" />
        </nav>
      </div>
      <div class="aa-s3-panel-bar">
        <fieldset class="aa-seg" aria-label="What to show">
          {looks.map((each) => (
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
        <button type="button" class="aa-ghost" onClick={readAgain} title="Read it again">
          ↻
        </button>
        <a class="aa-ghost" href={objectAddress(entry.uri, true)} download={entry.name}>
          <Icon of={Download} />
          Download
        </a>
        <a class="aa-ghost" href={routeFor("s3", look === "page" ? "preview" : look, { uri: entry.uri, run: "1" })}>
          Open as page
        </a>
      </div>
      {isReadable ? (
        <PanelReport look={look} entry={entry} service={service} again={again} />
      ) : (
        <Archived entry={entry} />
      )}
    </aside>
  );
}

/**
 * The file picked in the list, beside it, in two tabs: Preview, drawn in the page from its bytes (Previews.tsx: a
 * table's first rows, JSON as a tree, a picture, a video...; a file it can't draw says so, with a download), and
 * Details: its name, type, size, when it changed and where it is, from the listing at once (lib/fileDetails.ts), then
 * what S3 says about it (head(): its headers, tags and how it's stored), read when first shown and kept, so ‹ ›
 * stepping back through the files shows it at once. ⬇ Download saves it. An archived file isn't read: it says it
 * needs a restore first.
 */

import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry, Report, Service } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { startJob } from "../../jobs";
import { changedAgo } from "../../lib/ago";
import { fileFacts } from "../../lib/fileDetails";
import { kindOf } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { runs } from "../../state";
import { MaybeLink } from "../bits";
import { ReportBox } from "../Result";
import { FileIcon } from "./FileIcon";
import { PagePreview } from "./Previews";

export type Look = "page" | "head";

const LOOKS: { look: Look; label: string }[] = [
  { look: "page", label: "Preview" },
  { look: "head", label: "Details" },
];

const PANEL_ICON_SIZE = 24;

const kept = new Map<string, Report>();

type Reading = { state: "reading" } | { state: "read"; report: Report } | { state: "failed"; message: string };

function keyOf(look: Look, uri: string): string {
  return `${look} ${uri}`;
}

async function readLook(look: "head", uri: string): Promise<Report> {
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

function useReading(look: "head", uri: string, again: number): Reading {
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

function Facts({ entry }: { entry: BrowsedEntry }) {
  return (
    <dl class="aa-s3-facts">
      {fileFacts(entry).map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>
            {fact.copies ? <code>{fact.value}</code> : fact.value}
            {fact.copies && fact.value ? <CopyButton text={fact.value} /> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface DetailsProps {
  entry: BrowsedEntry;
  service: Service;
  again: number;
}

/** The file's facts from the listing, then S3's own report on it: headers, tags, encryption and how it's stored. */
function Details({ entry, service, again }: DetailsProps) {
  const reading = useReading("head", entry.uri, again);
  return (
    <div class="aa-s3-details">
      <Facts entry={entry} />
      <h3 class="aa-s3-details-head">What S3 says about it</h3>
      <Reported reading={reading} service={service} name={entry.name} />
    </div>
  );
}

interface PartProps extends DetailsProps {
  look: Look;
}

function PanelPart({ look, entry, service, again }: PartProps) {
  if (look === "head") return <Details entry={entry} service={service} again={again} />;
  if (entry.archived) return <Archived entry={entry} />;
  return <PagePreview entry={entry} again={again} />;
}

interface PanelProps {
  entry: BrowsedEntry;
  service: Service;
  previous: string;
  next: string;
  close: string;
}

export function FilePanel({ entry, service, previous, next, close }: PanelProps) {
  const [look, setLook] = useState<Look>("page");
  const [again, setAgain] = useState(0);
  const facts = [entry.size === null ? "" : humanSize(entry.size), changedAgo(entry.modified)].filter(Boolean);
  const readAgain = () => {
    kept.delete(keyOf("head", entry.uri));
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
          <MaybeLink href={previous} label="‹" title="The file before" />
          <MaybeLink href={next} label="›" title="The file after" />
          <MaybeLink href={close} label="✕" title="Close" />
        </nav>
      </div>
      <div class="aa-s3-panel-bar">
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
        <button type="button" class="aa-ghost" onClick={readAgain} title="Read it again">
          ↻
        </button>
        <a class="aa-ghost" href={objectAddress(entry.uri, true)} download={entry.name}>
          ⬇ Download
        </a>
      </div>
      <PanelPart look={look} entry={entry} service={service} again={again} />
    </aside>
  );
}

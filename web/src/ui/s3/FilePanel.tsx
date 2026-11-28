/**
 * The file picked in the list, beside it: its preview (the first rows of a table, a picture, a document's text: the
 * notebook's preview() report) or its details (head(): its headers, tags and how it's stored), read when it's
 * picked and kept, so ‹ › stepping back through the files shows them at once. An archived file isn't read: it says
 * it needs a restore first.
 */

import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { BrowsedEntry, Report, Service } from "../../api/types";
import { startJob } from "../../jobs";
import { changedAgo } from "../../lib/ago";
import { kindOf } from "../../lib/fileKinds";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { runs } from "../../state";
import { MaybeLink } from "../bits";
import { ReportBox } from "../Result";
import { FileIcon } from "./FileIcon";

export type Look = "preview" | "head";

const LOOKS: { look: Look; label: string }[] = [
  { look: "preview", label: "Preview" },
  { look: "head", label: "Details" },
];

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
async function runStep(call: string) {
  const job = await startJob({ service: "s3", call });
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
  return <ReportBox report={reading.report} waiting={false} service={service} onStep={runStep} />;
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

function PanelReport({ look, entry, service, again }: ReportPartProps) {
  const reading = useReading(look, entry.uri, again);
  return <Reported reading={reading} service={service} name={entry.name} />;
}

interface PanelProps {
  entry: BrowsedEntry;
  service: Service;
  previous: string;
  next: string;
  close: string;
}

export function FilePanel({ entry, service, previous, next, close }: PanelProps) {
  const [look, setLook] = useState<Look>("preview");
  const [again, setAgain] = useState(0);
  const isReadable = !entry.archived || look === "head";
  const facts = [entry.size === null ? "" : humanSize(entry.size), changedAgo(entry.modified)].filter(Boolean);
  const readAgain = () => {
    kept.delete(keyOf(look, entry.uri));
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
        <a class="aa-ghost" href={routeFor("s3", look, { uri: entry.uri, run: "1" })}>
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

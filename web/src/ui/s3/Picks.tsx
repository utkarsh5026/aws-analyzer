/**
 * The bar over the list while lines are picked: how many and what they hold (the server's plan of the .zip, folders
 * counted file by file), Download (one file as itself, more as one .zip, streamed by the server as it's made) and
 * Clear. What can't be zipped (too many files, too big, nothing in it) says so here, before any download starts.
 */

import { Download as DownloadIcon, FileArchive } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { downloadZip, objectAddress, type ZipPlan, zipPlan } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";

const PLAN_PAUSE_MS = 300;

type Planning = { state: "planning" } | { state: "planned"; plan: ZipPlan } | { state: "refused"; message: string };

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

function isOneFile(picks: BrowsedEntry[]): boolean {
  return picks.length === 1 && picks[0]?.kind === "file";
}

function usePlan(picks: BrowsedEntry[]): Planning {
  const [planning, setPlanning] = useState<Planning>({ state: "planning" });
  const key = picks.map((pick) => pick.uri).join("\n");
  useEffect(() => {
    let isCurrent = true;
    setPlanning({ state: "planning" });
    if (isOneFile(picks)) return;
    const timer = setTimeout(() => {
      zipPlan(picks.map((pick) => pick.uri))
        .then((plan) => isCurrent && setPlanning({ state: "planned", plan }))
        .catch((error) => isCurrent && setPlanning({ state: "refused", message: String(error?.message ?? error) }));
    }, PLAN_PAUSE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [key]);
  return planning;
}

function planWords(planning: Planning): string {
  if (planning.state === "planning") return "Counting what's in them…";
  if (planning.state === "refused") return planning.message;
  return `${count(planning.plan.files, "file")}, ${humanSize(planning.plan.bytes)}, as ${planning.plan.name}`;
}

function Download({ picks, planning }: { picks: BrowsedEntry[]; planning: Planning }) {
  const only = picks[0];
  if (only && isOneFile(picks)) {
    return (
      <a class="aa-run aa-run-link" href={objectAddress(only.uri, true)} download={only.name}>
        <Icon of={DownloadIcon} />
        Download
      </a>
    );
  }
  const isReady = planning.state === "planned";
  const save = () => {
    if (planning.state !== "planned") return;
    downloadZip(
      picks.map((pick) => pick.uri),
      planning.plan.name,
    );
  };
  return (
    <button type="button" class="aa-run" disabled={!isReady} onClick={save}>
      <Icon of={FileArchive} />
      Download .zip
    </button>
  );
}

/** The picks' bar, with Download and Clear. */
export function Picks({ picks, onClear }: { picks: BrowsedEntry[]; onClear: () => void }) {
  const planning = usePlan(picks);
  const said = isOneFile(picks) ? `${picks[0]?.name}, ${humanSize(picks[0]?.size ?? 0)}` : planWords(planning);
  return (
    <section class={`aa-s3-picks${planning.state === "refused" ? " aa-bad" : ""}`} aria-label="Picked">
      <strong>{`${count(picks.length, "line")} picked`}</strong>
      <span class="aa-s3-picks-said" role="status">
        {said}
      </span>
      <span class="aa-s3-gap" />
      <Download picks={picks} planning={planning} />
      <button type="button" class="aa-ghost" onClick={onClear}>
        Clear
      </button>
    </section>
  );
}

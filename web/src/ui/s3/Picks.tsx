/**
 * The bar in the list's header row while lines are picked: how many and what they hold (the server's plan of the .zip, folders
 * counted file by file), Download (one file as itself, more as one .zip, streamed by the server as it's made), Copy to
 * (another place in S3, when the server may write) and Clear. What can't be zipped (too many files, too big, nothing in it) says so here, before any download starts.
 */

import { Copy, Download as DownloadIcon, FileArchive } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { downloadZip, objectAddress, type ZipPlan, zipPlan } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { GHOST, RUN } from "../look";

const S3_PICKS = [
  "aa-s3-picks tw:flex-1 tw:min-w-0 tw:flex tw:items-center tw:gap-2.5 tw:py-1 tw:px-0",
  "tw:whitespace-nowrap tw:text-ink tw:text-[.84rem] tw:font-normal tw:[letter-spacing:0]",
  "tw:[text-transform:none] tw:[&_>_:not(.aa-s3-picks-said)]:flex-none",
].join(" ");
const S3_PICKS_SAID = [
  "aa-s3-picks-said tw:[flex:1_1_auto] tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:text-muted",
  "tw:[.aa-s3-picks.aa-bad_&]:text-bad",
].join(" ");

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
      <a
        class={`${RUN} aa-run-link tw:[&]:inline-block tw:no-underline tw:text-[.88rem]`}
        href={objectAddress(only.uri, true)}
        download={only.name}
      >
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
    <button type="button" class={RUN} disabled={!isReady} onClick={save}>
      <Icon of={FileArchive} />
      Download .zip
    </button>
  );
}

interface PicksProps {
  picks: BrowsedEntry[];
  onClear: () => void;
  /** Opens the copy panel on them; none when the server may not write to S3. */
  onCopy?: (() => void) | undefined;
}

/** The picks' bar, with Download, Copy to and Clear. */
export function Picks({ picks, onClear, onCopy }: PicksProps) {
  const planning = usePlan(picks);
  const said = isOneFile(picks) ? `${picks[0]?.name}, ${humanSize(picks[0]?.size ?? 0)}` : planWords(planning);
  return (
    <section class={`${S3_PICKS}${planning.state === "refused" ? " aa-bad" : ""}`} aria-label="Picked">
      <strong>{`${count(picks.length, "line")} picked`}</strong>
      <span class={S3_PICKS_SAID} role="status" title={said}>
        {said}
      </span>
      <Download picks={picks} planning={planning} />
      {onCopy ? (
        <button type="button" class={GHOST} title="Copy them to another folder or bucket" onClick={onCopy}>
          <Icon of={Copy} />
          Copy to…
        </button>
      ) : null}
      <button type="button" class={GHOST} onClick={onClear}>
        Clear
      </button>
    </section>
  );
}

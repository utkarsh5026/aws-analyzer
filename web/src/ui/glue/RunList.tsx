/**
 * A job's runs as lines, each a link to the run's page: how it went and why, when it started, how long it took beside
 * the longest of them, its cost, and what started it or which retry it was. The Runs tab narrows them; a run's page
 * lists its tries with the same lines.
 */

import type { JobRun } from "../../api/glue";
import { momentWords } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { runPage, shortRunId, tookTime } from "../../lib/glue";
import { FL_TABLE } from "../listLook";
import { RunPill, TONE_FILL } from "./parts";

const LINE = [
  "aa-gl-run tw:grid tw:grid-cols-[8em_minmax(0,1fr)_9em_12em_6em_10em] tw:items-center tw:gap-4 tw:py-2.5 tw:px-4.5",
  "tw:text-[.86rem] tw:text-ink! tw:no-underline! tw:hover:bg-paper tw:focus-visible:bg-paper",
].join(" ");
const MUTED = "tw:text-muted tw:text-[.8rem]";
const PERCENT = 100;

function startedBy(run: JobRun): string {
  if (run.attempt) return `retry ${run.attempt}`;
  return run.trigger || "by hand or from outside";
}

function RunLine({ job, run, longest, isHere }: { job: string; run: JobRun; longest: number; isHere: boolean }) {
  return (
    <li class="tw:border-t tw:border-line tw:first:border-t-0">
      <a
        class={`${LINE}${isHere ? " tw:bg-paper" : ""}`}
        href={runPage(job, run.id)}
        aria-current={isHere ? "true" : undefined}
      >
        <RunPill run={run} />
        <span class="tw:min-w-0 tw:truncate" title={run.why || run.id}>
          {run.why || <code class="tw:text-[.78rem] tw:text-muted">{shortRunId(run.id)}</code>}
        </span>
        <span class={MUTED}>{run.started ? momentWords(run.started) : "not started yet"}</span>
        <span class="tw:grid tw:grid-cols-[6em_1fr] tw:items-center tw:gap-2 tw:[font-variant-numeric:tabular-nums]">
          {tookTime(run.seconds)}
          <span aria-hidden="true">
            <i
              class={`tw:block tw:h-1.5 tw:rounded-[3px] ${TONE_FILL[run.tone] ?? TONE_FILL.idle}`}
              style={{ width: `${Math.max((run.seconds / longest) * PERCENT, 2)}%` }}
            />
          </span>
        </span>
        <span class="tw:text-right tw:[font-variant-numeric:tabular-nums]">{monthlyMoney(run.cost)}</span>
        <span class={`${MUTED} tw:truncate`}>{startedBy(run)}</span>
      </a>
    </li>
  );
}

/** The runs, `here` marked as the one whose page this is. */
export function RunList({
  job,
  runs,
  label,
  here = "",
}: {
  job: string;
  runs: JobRun[];
  label: string;
  here?: string;
}) {
  const longest = Math.max(...runs.map((run) => run.seconds), 1);
  return (
    <ul class={`${FL_TABLE} tw:m-0 tw:p-0 tw:list-none`} aria-label={label}>
      {runs.map((run) => (
        <RunLine key={run.id} job={job} run={run} longest={longest} isHere={run.id === here} />
      ))}
    </ul>
  );
}

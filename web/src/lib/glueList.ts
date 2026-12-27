/**
 * What the Glue job list does with the jobs it read, none of it asking AWS: the views that keep some of them, the
 * search, the order a click on a column sorts by, and the job the banner leads with. The ECS service list (ecsList.ts)
 * is its model.
 */

import type { JobListing, JobListStep, JobRun, ListedJob } from "../api/glue";
import { type DayWindow, dayQuery, inDays } from "./dayWindow";
import type { StepState } from "./functionList";
import { GLUE } from "./glue";
import { matchesTyped } from "./pasted";

export const JOB_STEPS: JobListStep[] = ["list", "runs"];

export interface JobChip {
  key: string;
  label: string;
  tone: string;
  keeps: (job: ListedJob) => boolean;
}

/** Whether its status is a warning. */
export function isWorthALook(job: ListedJob): boolean {
  return job.tone === "bad" || job.tone === "warn";
}

export const JOB_CHIPS: JobChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "worth", label: "Worth a look", tone: "bad", keeps: isWorthALook },
  { key: "failed", label: "Runs failed", tone: "bad", keeps: (job) => job.failed > 0 },
  { key: "going", label: "Running", tone: "", keeps: (job) => job.recent.some((run) => run.tone === "going") },
  { key: "idle", label: "No runs", tone: "", keeps: (job) => job.monthly !== null && job.runs === 0 },
];

/** How many jobs each view keeps, by its key. */
export function chipCounts(jobs: ListedJob[]): Record<string, number> {
  return Object.fromEntries(JOB_CHIPS.map((chip) => [chip.key, jobs.filter(chip.keeps).length]));
}

/** The views worth offering: all, the one picked, and every other that keeps something. */
export function offeredChips(counts: Record<string, number>, picked: string): JobChip[] {
  return JOB_CHIPS.filter((chip) => chip.key === "all" || chip.key === picked || (counts[chip.key] ?? 0) > 0);
}

/** Whether every word of `text` is in the job's name, kind, version, size, schedule or status. */
export function matchesSearch(job: ListedJob, text: string): boolean {
  const searched = [job.name, job.kind, job.version, job.size, job.starts, job.status, job.why].join(" ");
  return matchesTyped({ service: GLUE, names: [job.name], text: searched }, text);
}

export type JobSortColumn = "name" | "problems" | "runs" | "typical" | "cost";

export interface JobSorting {
  column: JobSortColumn;
  descending: boolean;
}

export const FIRST_SORT: JobSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<JobSortColumn, (job: ListedJob) => number | null>> = {
  runs: (job) => job.runs,
  typical: (job) => job.typical_seconds,
  cost: (job) => job.monthly,
};

/** The jobs in the order asked, ties by name; one with nothing known for the column goes last either way. */
export function sortJobs(jobs: ListedJob[], sorting: JobSorting): ListedJob[] {
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const byName = (one: ListedJob, other: ListedJob) => one.name.localeCompare(other.name);
  return [...jobs].sort((one, other) => {
    if (sorting.column === "name") return direction * byName(one, other);
    if (!value) return direction * compareRanks(one.rank, other.rank) || byName(one, other);
    const [first, second] = [value(one), value(other)];
    if (first === null || second === null)
      return Number(first === null) - Number(second === null) || byName(one, other);
    return direction * (first - second) || byName(one, other);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: JobSorting, column: JobSortColumn): JobSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The jobs the view and the search keep, in the order asked. */
export function shownJobs(
  jobs: ListedJob[],
  options: { chip: string; text: string; sorting: JobSorting },
): ListedJob[] {
  const chip = JOB_CHIPS.find((each) => each.key === options.chip);
  const kept = jobs.filter((job) => (chip?.keeps(job) ?? true) && matchesSearch(job, options.text));
  return sortJobs(kept, options.sorting);
}

/** The job the banner leads with: the first, in problems-first order, that's failing or can't run; undefined with none. */
export function leadingJob(jobs: ListedJob[]): ListedJob | undefined {
  return sortJobs(jobs, FIRST_SORT).find(
    (job) => job.tone === "bad" && job.findings.some((finding) => finding.level === "warn"),
  );
}

export interface JobTotals {
  runs: number;
  failed: number;
  cost: number;
  failedCost: number;
}

/** What the region's jobs did in the window, added up. */
export function listTotals(jobs: ListedJob[]): JobTotals {
  const totals = { runs: 0, failed: 0, cost: 0, failedCost: 0 };
  for (const job of jobs) {
    totals.runs += job.runs;
    totals.failed += job.failed;
    totals.cost += job.cost;
    totals.failedCost += job.failed_cost;
  }
  return totals;
}

const LEAST_HEIGHT = 0.18;

/** A job's newest runs as bars, each a share (0 to 1) of its longest. */
export function recentBars(runs: JobRun[]): { id: string; tone: string; height: number }[] {
  const longest = Math.max(...runs.map((run) => run.seconds), 1);
  return runs.map((run) => ({ id: run.id, tone: run.tone, height: Math.max(run.seconds / longest, LEAST_HEIGHT) }));
}

/** What's under the bars: '11 runs, 8 failed'. */
export function runsWords(job: ListedJob, days: DayWindow): string {
  if (!job.runs) return `none ${inDays(days)}`;
  const runs = `${job.runs.toLocaleString("en-US")} run${job.runs === 1 ? "" : "s"}`;
  return job.failed ? `${runs}, ${job.failed} failed` : runs;
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: JobListing): JobListStep | null {
  return JOB_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/glue/jobs for a step. */
export function listAddress(step: JobListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${GLUE}/jobs?${query.toString()}`;
}

export interface JobStepLine {
  step: JobListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<JobListStep, { label: string; title: string }> = {
  list: { label: "Jobs and what starts them", title: "Reading the region's jobs and triggers…" },
  runs: { label: "Their runs", title: "Reading each job's runs…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: JobListStep[], reading: JobListStep | null, failed: boolean): JobStepLine[] {
  return JOB_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** What the list says when there's nothing to show. */
export function emptyWords(listing: JobListing, text: string): string {
  if (!listing.jobs.length) return `No Glue jobs in ${listing.region || "this region"}.`;
  return text ? `No job matches '${text}'.` : "No job in this view.";
}

/**
 * SageMaker's pages, the pure side: the tabs (each a page of the service's own, so `#/sagemaker_env/training` opens
 * the Training jobs tab, not a command's report), a training job's page (`#/sagemaker_env/@training_job/<name>`), where
 * a report's call goes on them, what each tab counts, and the places things fall in the charts.
 */

import type {
  AccessLane,
  AccessMoment,
  AccessPage,
  BilledThing,
  EndpointsPage,
  EnvsPage,
  JobLine,
  JobPhase,
  PipelinesPage,
  RunningPage,
  StepBox,
  TrainingPage,
} from "../api/sagemaker";
import type { Action } from "../blocks/types";
import { askedDays, type DayLimits, type DayWindow, dayLimits, dayQuery, pickedWindow } from "./dayWindow";
import { pageRoute, routeFor } from "./route";
import { MACHINE_PAGE, SAGEMAKER } from "./thisMachine";
import { readArgs } from "./timeWindow";

export const TRAINING_JOB_KIND = "training_job";
export const MACHINE_TAB = MACHINE_PAGE;
export const DISK_TAB = "disk";
export const ENVS_TAB = "envs";
export const RUNNING_TAB = "running";
export const TRAINING_TAB = "training";
export const ENDPOINTS_TAB = "endpoints";
export const PIPELINES_TAB = "pipelines";
export const ACCESS_TAB = "access";

const DAY_MS = 86_400_000;
const PERCENT = 100;
const SMALL_MONEY = 0.01;
/** What each tab that reads a window can read: jobs and events by when they happened, requests by the UTC day. */
const TAB_LIMITS: Record<string, DayLimits> = {
  [TRAINING_TAB]: dayLimits("rolling", 7, 90),
  [ENDPOINTS_TAB]: dayLimits("calendar", 30, 90),
  [ACCESS_TAB]: dayLimits("rolling", 30, 90, 90),
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One tab: its address, its label, what its hover card says, and whether it's about the whole account. */
export interface SageMakerTab {
  key: string;
  label: string;
  about: string;
  shows: string[];
  reads: string;
  isAccount: boolean;
}

export const SAGEMAKER_TABS: SageMakerTab[] = [
  {
    key: MACHINE_TAB,
    label: "This machine",
    about: "Has this notebook room to work, and what does it cost while I do?",
    shows: ["CPU, memory, GPU and disk, live", "Each kernel and what it holds", "Its cost and its settings"],
    reads: "this machine's own files every few seconds, and the notebook's settings",
    isAccount: false,
  },
  {
    key: DISK_TAB,
    label: "Disk",
    about: "What fills the disk, and what's safe to clear?",
    shows: ["The biggest folders and files", "Caches and trash, with the command for each", "What to move to S3"],
    reads: "the names and sizes of your files; nothing is deleted",
    isAccount: false,
  },
  {
    key: ENVS_TAB,
    label: "Environments",
    about: "Which Python does each kernel start, and will it still be there tomorrow?",
    shows: [
      "Each kernel beside its environment",
      "The ones lost when the notebook stops",
      "Kernels that fail to start",
    ],
    reads: "the environments' and kernels' files, without running any of them",
    isAccount: false,
  },
  {
    key: RUNNING_TAB,
    label: "Running now",
    about: "What's billing by the hour, and what did somebody forget?",
    shows: [
      "Notebooks, endpoints and jobs by what they cost",
      "The command that stops each",
      "Stopped notebooks' disks",
    ],
    reads: "SageMaker's notebooks, apps, endpoints and jobs, and each endpoint's requests",
    isAccount: true,
  },
  {
    key: TRAINING_TAB,
    label: "Training jobs",
    about: "Which training jobs failed, and why?",
    shows: ["Each job in time, failures first", "Why each failed and what to change", "What they cost"],
    reads: "SageMaker's training jobs; a job's log when it's opened",
    isAccount: true,
  },
  {
    key: ENDPOINTS_TAB,
    label: "Endpoints",
    about: "Which endpoints does nobody call, and what do they cost?",
    shows: ["Requests a day for each endpoint", "What each costs a month", "How to delete one and bring it back"],
    reads: "SageMaker's endpoints and CloudWatch's requests a day",
    isAccount: true,
  },
  {
    key: PIPELINES_TAB,
    label: "Pipelines",
    about: "Which pipeline is failing, and at which step?",
    shows: ["Each pipeline's latest runs", "A run drawn step by step", "How to retry from the step that failed"],
    reads: "SageMaker's pipelines, their latest runs and the steps of the one shown",
    isAccount: true,
  },
  {
    key: ACCESS_TAB,
    label: "Who got in",
    about: "Who opened the notebooks, from where, and who was refused?",
    shows: ["Each person's sign-ins in time", "Refused tries and the root user", "The addresses they came from"],
    reads: "CloudTrail's event history",
    isAccount: true,
  },
];

/** The tab named `key`, This machine for one there isn't. */
export function sagemakerTabOf(key: string): SageMakerTab {
  return SAGEMAKER_TABS.find((tab) => tab.key === key) ?? (SAGEMAKER_TABS[0] as SageMakerTab);
}

/** A tab's address, with its own options (what's picked, the days read). */
export function sagemakerPage(tab: string, options: Record<string, string> = {}): string {
  return routeFor(SAGEMAKER, tab, options);
}

/** A training job's own page. */
export function trainingJobPage(name: string): string {
  return pageRoute(SAGEMAKER, TRAINING_JOB_KIND, name);
}

/** Where a part of the pages is read from, the empty options left out. */
export function sagemakerAddress(part: string, options: Record<string, string> = {}): string {
  const filled = Object.entries(options).filter(([, value]) => value !== "");
  return `api/${SAGEMAKER}/${part}${filled.length ? `?${new URLSearchParams(filled).toString()}` : ""}`;
}

/** The days a tab reads and what it can read, or null for a tab that shows how things are now. */
export function tabDays(
  tab: string,
  args: Record<string, string>,
  now = new Date(),
): { days: DayWindow; limits: DayLimits } | null {
  const limits = TAB_LIMITS[tab];
  return limits ? { days: askedDays(args, limits, now), limits } : null;
}

/** The address a tab is read from, for the options its own address holds. */
export function tabAddress(tab: string, args: Record<string, string>, now = new Date()): string {
  if (tab === DISK_TAB) return sagemakerAddress(tab, { path: args.path ?? "" });
  const asked = tabDays(tab, args, now);
  if (!asked) return sagemakerAddress(tab);
  if (tab === TRAINING_TAB) return sagemakerAddress(tab, readArgs(pickedWindow(asked.days), now));
  return sagemakerAddress(tab, dayQuery(asked.days));
}

const FIRST_ARGUMENT: Record<string, string> = {
  instance: "name",
  disk: "path",
  training_jobs: "since",
  training_job: "name",
  pipeline_run: "pipeline",
};
const TAB_OF_COMMAND: Record<string, string> = {
  instance: MACHINE_TAB,
  disk: DISK_TAB,
  envs: ENVS_TAB,
  running: RUNNING_TAB,
  access: ACCESS_TAB,
  training_jobs: TRAINING_TAB,
  training_job: TRAINING_TAB,
  endpoints: ENDPOINTS_TAB,
  pipelines: PIPELINES_TAB,
  pipeline_run: PIPELINES_TAB,
};
const KEPT_OPTIONS = new Set(["path", "since", "until", "days", "pipeline", "run"]);

function textsOf(action: Action): Record<string, string> {
  const named: Record<string, unknown> = { ...action.kwargs };
  const first = FIRST_ARGUMENT[action.command ?? ""];
  if (first && action.args?.length) named[first] = action.args[0];
  const texts = Object.entries(named).filter(([, value]) => typeof value === "string" || typeof value === "number");
  return Object.fromEntries(texts.map(([name, value]) => [name, String(value)]));
}

/**
 * Where a SageMaker call opens: training_job('bert') -> the job's page, instance('old-experiment') -> that notebook
 * picked in Running now, disk() -> the Disk tab; null for a command line or a call with no place (new_env, which is
 * run in a cell).
 */
export function sagemakerPageForAction(action: Action): string | null {
  const tab = TAB_OF_COMMAND[action.command ?? ""];
  if (action.cli || !tab) return null;
  const { name = "", ...texts } = textsOf(action);
  if (action.command === "training_job" && name) return trainingJobPage(name);
  if (action.command === "instance" && name) return sagemakerPage(RUNNING_TAB, { pick: name });
  return sagemakerPage(tab, Object.fromEntries(Object.entries(texts).filter(([each]) => KEPT_OPTIONS.has(each))));
}

/** What a link to a finding's place says. */
export function sagemakerLabelFor(action: Action): string {
  return `Open ${sagemakerTabOf(TAB_OF_COMMAND[action.command ?? ""] ?? MACHINE_TAB).label}`;
}

/** What a tab's label counts: how many things need a look there, and whether something broke. */
export interface TabCount {
  count: number;
  isBad: boolean;
}

const COUNTS: Record<string, (page: unknown) => TabCount> = {
  [ENVS_TAB]: (page) => {
    const { lost, broken } = page as EnvsPage;
    return { count: lost + broken, isBad: false };
  },
  [RUNNING_TAB]: (page) => ({ count: (page as RunningPage).totals?.forgotten ?? 0, isBad: false }),
  [TRAINING_TAB]: (page) => ({ count: (page as TrainingPage).totals.failed, isBad: true }),
  [ENDPOINTS_TAB]: (page) => ({ count: (page as EndpointsPage).totals?.idle ?? 0, isBad: false }),
  [PIPELINES_TAB]: (page) => ({
    count: (page as PipelinesPage).pipelines.filter((each) => each.tone === "bad").length,
    isBad: true,
  }),
  [ACCESS_TAB]: (page) => ({ count: (page as AccessPage).totals?.refused ?? 0, isBad: true }),
};

/** What needs a look on a tab that was read, null when nothing does. */
export function attentionOn(tab: string, page: unknown): TabCount | null {
  const found = page ? COUNTS[tab]?.(page) : undefined;
  return found?.count ? found : null;
}

function isNamed(thing: BilledThing, pick: string): boolean {
  return [thing.key, thing.name, thing.lookup, thing.lookup.split("/").pop()].includes(pick);
}

/** What the address picks out of Running now, by key, name or 'domain/space'; the first forgotten, else the dearest. */
export function pickedThing(running: BilledThing[], pick: string | undefined): BilledThing | undefined {
  const named = pick ? running.find((thing) => isNamed(thing, pick)) : undefined;
  return named ?? running.find((thing) => thing.is_forgotten) ?? running[0];
}

/** Whether an address asks for a notebook that isn't running (stopped, or not there). */
export function isNotRunning(running: BilledThing[], pick: string | undefined): boolean {
  return Boolean(pick) && !running.some((thing) => isNamed(thing, pick as string));
}

/** The job an address names, the first (the newest failure) when it names none. */
export function pickedJob(jobs: JobLine[], name: string | undefined): JobLine | undefined {
  return jobs.find((job) => job.name === name) ?? jobs[0];
}

/** Dollars with cents, '<$0.01' for less than one, '—' when the price isn't known. */
export function dollars(amount: number | null): string {
  if (amount === null) return "—";
  if (amount > 0 && amount < SMALL_MONEY) return "<$0.01";
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Whole dollars, for a month's estimate: '$4,289'. */
export function wholeDollars(amount: number): string {
  return amount < 10 ? dollars(amount) : `$${Math.round(amount).toLocaleString("en-US")}`;
}

/** 'Dec 23', the UTC day of a moment. */
export function dayLabel(moment: number): string {
  const at = new Date(moment);
  return `${MONTHS[at.getUTCMonth()] ?? ""} ${at.getUTCDate()}`;
}

/** '17:25', in UTC. */
function clockWords(moment: number): string {
  return new Date(moment).toISOString().slice(11, 16);
}

/** '17:23:03', the UTC second a log line was written; '' without one. */
export function logTime(iso: string | null): string {
  return iso ? new Date(iso).toISOString().slice(11, 19) : "";
}

/** 'Dec 23 17:21 to 17:25 UTC', or with both days when it ran past midnight. */
export function spanLabel(from: string | null, to: string | null): string {
  if (!from) return "";
  const start = Date.parse(from);
  const first = `${dayLabel(start)} ${clockWords(start)}`;
  if (!to) return `since ${first} UTC`;
  const end = Date.parse(to);
  const last = dayLabel(end) === dayLabel(start) ? clockWords(end) : `${dayLabel(end)} ${clockWords(end)}`;
  return `${first} to ${last} UTC`;
}

/** Where a moment falls between two others, 0 to 100. */
export function placeBetween(iso: string, since: string, until: string): number {
  const start = Date.parse(since);
  const share = (Date.parse(iso) - start) / Math.max(1, Date.parse(until) - start);
  return Number.isNaN(share) ? 0 : Math.min(PERCENT, Math.max(0, share * PERCENT));
}

/** A tick under a chart in time: where it goes, 0 to 100, and what it says. */
export interface Tick {
  at: number;
  label: string;
}

/** `count` ticks evenly spread from `since` to `until`, the last one 'now'. */
export function timeTicks(since: string, until: string, count: number, now = Date.now()): Tick[] {
  const start = Date.parse(since);
  const length = Date.parse(until) - start;
  const reachesNow = Date.parse(until) > now - DAY_MS / 24;
  return Array.from({ length: count }, (_, index) => {
    const share = index / Math.max(1, count - 1);
    const moment = start + length * share;
    const label = length <= DAY_MS ? clockWords(moment) : dayLabel(moment);
    return { at: share * PERCENT, label: index === count - 1 && reachesNow ? "now" : label };
  });
}

/** A job on the timeline: where its bar starts and how wide it is, 0 to 100. */
export function jobBar(job: JobLine, since: string, until: string): { left: number; width: number } {
  const from = job.started ?? job.created ?? until;
  const to = job.ended ?? (job.tone === "live" ? until : from);
  const left = placeBetween(from, since, until);
  return { left, width: Math.max(0, placeBetween(to, since, until) - left) };
}

/** When the training jobs' timeline starts: the window's start, else the oldest job's, a day back at least. */
export function timelineStart(page: Pick<TrainingPage, "since" | "until" | "jobs">): string {
  if (page.since) return page.since;
  const starts = page.jobs.map((job) => Date.parse(job.created ?? page.until));
  return new Date(Math.min(Date.parse(page.until) - DAY_MS, ...starts)).toISOString();
}

/** How wide each phase of a job is drawn: its share of the time, never too thin to read. */
export function phaseShares(phases: JobPhase[], thinnest = 0.14): number[] {
  const total = phases.reduce((sum, phase) => sum + phase.seconds, 0);
  return phases.map((phase) => Math.max(thinnest, total ? phase.seconds / total : 0));
}

/** A piece of an error's line, marked when it's the file or the line the script broke at. */
export interface ErrorPiece {
  text: string;
  isMarked: boolean;
}

/** A traceback's line in pieces, the script's file name and the line number marked. */
export function errorPieces(line: string, file: string, at: number): ErrorPiece[] {
  const name = file.split("/").pop() ?? "";
  const place = `line ${at}`;
  if (!name || !line.includes(name) || !line.includes(place)) return [{ text: line, isMarked: false }];
  const nameAt = line.indexOf(name);
  const numberAt = line.indexOf(place, nameAt) + "line ".length;
  const numberEnd = numberAt + String(at).length;
  return [
    { text: line.slice(0, nameAt), isMarked: false },
    { text: name, isMarked: true },
    { text: line.slice(nameAt + name.length, numberAt), isMarked: false },
    { text: line.slice(numberAt, numberEnd), isMarked: true },
    { text: line.slice(numberEnd), isMarked: false },
  ].filter((piece) => piece.text);
}

/** The step an address names, else the one that broke, else the one running, else the first. */
export function pickedStep(steps: StepBox[], name: string | undefined): StepBox | undefined {
  return (
    steps.find((step) => step.name === name) ??
    steps.find((step) => step.tone === "bad") ??
    steps.find((step) => step.tone === "live") ??
    steps[0]
  );
}

/** What a dot on a person's lane stands for. */
export type MomentKind = "refused" | "root" | "opened" | "switched";

export function momentKind(moment: AccessMoment): MomentKind {
  if (moment.refused) return "refused";
  if (moment.is_root) return "root";
  return moment.action === "opened" ? "opened" : "switched";
}

/** Everyone's moments together, newest first. */
export function latestMoments(lanes: AccessLane[], most: number): AccessMoment[] {
  const all = lanes.flatMap((lane) => lane.moments);
  return all.sort((one, other) => Date.parse(other.when) - Date.parse(one.when)).slice(0, most);
}

function times(count: number): string {
  if (count === 1) return "once";
  return count === 2 ? "twice" : `${count} times`;
}

/** 'opened twice · 81.2.69.142': what a person did, and from where. */
export function laneWords(lane: AccessLane): string {
  const did = [
    lane.refused ? `refused ${times(lane.refused)}` : "",
    lane.sign_ins ? `opened ${times(lane.sign_ins)}` : "",
  ].filter(Boolean);
  const from = lane.ips.length === 1 ? (lane.ips[0] ?? "") : `${lane.ips.length} addresses`;
  return [did.join(", ") || "started or stopped a notebook", from].join(" · ");
}

/**
 * An ECS service's own page (`#/ecs/@service/prod/checkout-api`): its tabs, its addresses, the verdict's buttons, and
 * the arithmetic of its CPU and memory chart. The region's list of services is ecsList.ts.
 */

import type { EcsDeployment, EcsPage, EcsTask, UsagePoint } from "../api/ecs";
import { askedDays, type DayWindow, dayArgs, dayLimits, dayQuery } from "./dayWindow";
import { groupLinesPage } from "./logsPage";
import { pageRoute } from "./route";

export const ECS = "ecs";
export const SERVICE_KIND = "service";
/** The list of services' address: #/ecs/services. */
export const SERVICE_LIST_PAGE = "services";
export const OVERVIEW_TAB = "overview";
export const TASKS_TAB = "tasks";
export const EVENTS_TAB = "events";
export const SETTINGS_TAB = "settings";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 14;
/** The days its pages can read. */
export const DAY_LIMITS = dayLimits("rolling", DEFAULT_DAYS, MOST_DAYS);

export interface EcsTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const ECS_TABS: EcsTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is this service up, and what should I fix first?",
    shows: ["How many tasks run, and why any are missing", "CPU and memory against what a task has", "Cost a month"],
    reads: "ECS and CloudWatch's AWS/ECS numbers",
  },
  {
    key: TASKS_TAB,
    label: "Tasks",
    about: "Why did a task stop, and what did it say last?",
    shows: ["Tasks running now", "Those that stopped in about the last hour, with why", "Each one's last log lines"],
    reads: "ECS, and CloudWatch Logs for the task you open",
  },
  {
    key: EVENTS_TAB,
    label: "Events",
    about: "What has ECS been doing with it?",
    shows: ["Each deployment and how it went", "ECS's last 100 messages, newest first"],
    reads: "ECS",
  },
  {
    key: SETTINGS_TAB,
    label: "Settings",
    about: "How is it set up?",
    shows: [
      "Its containers, images and logs",
      "Names of its environment variables and secrets, never values",
      "Network and roles",
    ],
    reads: "ECS's service and task definition",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function ecsTabOf(args: Record<string, string>): EcsTab {
  return ECS_TABS.find((tab) => tab.key === args.tab) ?? (ECS_TABS[0] as EcsTab);
}

/** The days an address asks for: since= and until=, the usual ones when it asks for none. */
export function daysOf(args: Record<string, string>): DayWindow {
  return askedDays(args, DAY_LIMITS);
}

/** A service's page ('prod/checkout-api'), on a tab (the Overview when ''), with a task open when it's named. */
export function servicePage(ref: string, tab = "", options: { days?: DayWindow; task?: string } = {}): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  if (options.days) Object.assign(args, dayArgs(options.days, DEFAULT_DAYS));
  if (options.task) args.task = options.task;
  return pageRoute(ECS, SERVICE_KIND, ref, args);
}

/** GET /api/ecs/service. */
export function pageAddress(ref: string, days: DayWindow, refresh = false): string {
  const query = new URLSearchParams({ ref, ...dayQuery(days) });
  if (refresh) query.set("refresh", "true");
  return `api/${ECS}/service?${query.toString()}`;
}

/** GET /api/ecs/task-log, for a task's first essential container unless one is named. */
export function taskLogAddress(task: Pick<EcsTask, "id" | "cluster">, container = ""): string {
  const query = new URLSearchParams({ cluster: task.cluster, task: task.id });
  if (container) query.set("container", container);
  return `api/${ECS}/task-log?${query.toString()}`;
}

/** Whether a task failed: stopped for a reason that isn't routine. */
export function isFailed(task: EcsTask): boolean {
  return task.is_stopped && task.tone === "bad";
}

/** The newest task that failed, whose lines are the first place to look. */
export function newestFailure(page: EcsPage): EcsTask | undefined {
  return page.tasks.find(isFailed);
}

/** The verdict's buttons: why the last task failed when one did, else ECS's events, and all its logs when it keeps some. */
export function verdictLinks(page: EcsPage): { label: string; href: string; isPrimary: boolean }[] {
  const { ref, log_groups: groups } = page.service;
  const failed = newestFailure(page);
  const links = failed
    ? [
        {
          label: "See its last lines",
          href: servicePage(ref, TASKS_TAB, { days: page, task: failed.id }),
          isPrimary: true,
        },
      ]
    : [
        {
          label: "Events",
          href: servicePage(ref, EVENTS_TAB, { days: page }),
          isPrimary: page.verdict.tone === "bad",
        },
      ];
  if (groups.length) links.push({ label: "All its logs", href: groupLinesPage(groups), isPrimary: false });
  return links;
}

const LEAST_TOP = 25;
const TOP_STEP = 25;
const FULL = 100;

/** The chart's top: 100% once anything passes 60%, so the limit shows, else the next quarter over the highest. */
export function chartTop(points: UsagePoint[]): number {
  const highest = Math.max(0, ...points.flatMap((point) => [point.cpu_most ?? 0, point.memory_most ?? 0]));
  if (highest > 60) return Math.max(FULL, Math.ceil(highest / TOP_STEP) * TOP_STEP);
  return Math.max(LEAST_TOP, Math.ceil(highest / TOP_STEP) * TOP_STEP);
}

/** Where each moment sits between the first and last hour, 0 to 1. */
export function placeOf(iso: string, points: UsagePoint[]): number {
  const first = new Date(points[0]?.time ?? iso).getTime();
  const last = new Date(points.at(-1)?.time ?? iso).getTime();
  return last > first ? (new Date(iso).getTime() - first) / (last - first) : 0;
}

/** A line through one number of each hour, broken where an hour has none. x and y are where a place and a percent go. */
export function usagePath(
  points: UsagePoint[],
  key: "cpu_most" | "memory_most",
  x: (index: number) => number,
  y: (percent: number) => number,
): string {
  let path = "";
  let isDrawing = false;
  points.forEach((point, index) => {
    const value = point[key];
    if (value === null) {
      isDrawing = false;
      return;
    }
    path += `${isDrawing ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    isDrawing = true;
  });
  return path;
}

/** The deployments that began inside the chart's hours, each with its place from 0 to 1. */
export function deploysOn(points: UsagePoint[], deployments: EcsDeployment[]): { place: number; label: string }[] {
  if (points.length < 2) return [];
  return deployments
    .filter((deployment) => deployment.created)
    .map((deployment) => ({ place: placeOf(deployment.created as string, points), label: deployment.definition }))
    .filter((deploy) => deploy.place >= 0 && deploy.place <= 1.05)
    .map((deploy) => ({ ...deploy, place: Math.min(deploy.place, 1) }));
}

/** The first hour of each day on the chart, for its axis. */
export function dayTicks(points: { time: string }[]): { index: number; label: string }[] {
  const ticks: { index: number; label: string }[] = [];
  let before = "";
  points.forEach((point, index) => {
    const label = new Date(point.time).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    if (before && label !== before) ticks.push({ index, label });
    before = label;
  });
  return ticks;
}

export function percentWords(value: number | null): string {
  return value === null ? "—" : `${Math.round(value)}%`;
}

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;

/** How long a task ran: '42 s', '4 min', '3 h 20 min', '2 days'. */
export function ranWords(seconds: number): string {
  if (seconds < MINUTE) return `${Math.round(seconds)} s`;
  if (seconds < HOUR) return `${Math.round(seconds / MINUTE)} min`;
  const minutes = Math.round((seconds % HOUR) / MINUTE);
  if (seconds < DAY) return `${Math.floor(seconds / HOUR)} h${minutes ? ` ${minutes} min` : ""}`;
  const days = Math.round(seconds / DAY);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** What a task's line says of its time: 'ran 4 min', 'never started', or how long it's been up. */
export function taskTime(task: EcsTask, now: number): string {
  if (!task.started) return task.is_stopped ? "never started" : "not up yet";
  if (task.seconds !== null) return `ran ${ranWords(task.seconds)}`;
  return `up ${ranWords((now - new Date(task.started).getTime()) / 1000)}`;
}

/** 14:05:09, as the reader's clock says it. */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB");
}

/** 'Dec 24, 2026', for something that may be years old. */
export function dateWords(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** 'Dec 24, 14:05', as the reader's clock says it. */
export function momentWords(iso: string): string {
  const moment = new Date(iso);
  const day = moment.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day}, ${moment.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/**
 * What SageMaker's "This machine" page works out from what the server read and what its live stream sends: where the
 * verdict's buttons go, each kernel's state in words, the history kept to its last ten minutes as points come in, the
 * burst of work the chart names, the cost ticking up between readings, and the disk's parts as one bar. Pure, so
 * Vitest checks it.
 */

import type { DiskPart, LiveProcess, MachineCost, MachineDisk, MachinePoint } from "../api/sagemaker";
import { humanSize } from "./progress";

export const SAGEMAKER = "sagemaker_env";
export const MACHINE_PAGE = "machine";
export const MACHINE_STREAM = `api/live/${SAGEMAKER}/${MACHINE_PAGE}`;

const SECOND = 1000;
const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;
const PERCENT = 100;
const BURST_CPU = 0.12;
const FEWEST_BURST_POINTS = 2;
const MOST_LINKS = 2;

/** One of the verdict's buttons: what it says, where it goes, whether it's the one to press first. */
export interface VerdictLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/** The parts of the page a verdict's button scrolls to. */
export type MachinePlace = "disk" | "fixes" | "running";

/** The page's address, scrolled to `place` when it names one. */
export function machinePage(place = ""): string {
  return `#/${SAGEMAKER}/${MACHINE_PAGE}${place ? `?focus=${place}` : ""}`;
}

/** What the caches and trash the disk report found add up to. */
export function clearableTotal(disk: MachineDisk | null): number {
  return disk ? disk.clearable.reduce((sum, part) => sum + part.size, 0) : 0;
}

function linkFor(part: string, disk: MachineDisk | null): Omit<VerdictLink, "isPrimary"> | null {
  const freeable = clearableTotal(disk);
  if (part === "disk") {
    return { label: freeable ? `Free ${humanSize(freeable)}` : "See what fills the disk", href: machinePage("disk") };
  }
  if (part === "gpu") return { label: "See the cheaper instance", href: machinePage("fixes") };
  if (part === "memory") return { label: "See what holds memory", href: machinePage("running") };
  if (part === "idle") return { label: "Turn on idle shutdown", href: machinePage("fixes") };
  return null;
}

/** The verdict's buttons: one per problem it names, in its order, at most two, the first to press filled. */
export function hostVerdictLinks(parts: string[], disk: MachineDisk | null): VerdictLink[] {
  const links: VerdictLink[] = [];
  for (const part of parts) {
    const link = linkFor(part, disk);
    if (!link || links.some((each) => each.href === link.href)) continue;
    links.push({ ...link, isPrimary: !links.length });
    if (links.length === MOST_LINKS) break;
  }
  return links;
}

/** 42 -> '42 s', 400 -> '7 min', 11520 -> '3 h 12 min', 190000 -> '2 d 4 h'. */
export function spanWords(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < MINUTE) return `${whole} s`;
  if (whole < HOUR) return `${Math.round(whole / MINUTE)} min`;
  if (whole < DAY) {
    const minutes = Math.floor((whole % HOUR) / MINUTE);
    return `${Math.floor(whole / HOUR)} h${minutes ? ` ${minutes} min` : ""}`;
  }
  const hours = Math.floor((whole % DAY) / HOUR);
  return `${Math.floor(whole / DAY)} d${hours ? ` ${hours} h` : ""}`;
}

function secondsSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.max(0, (now - at) / SECOND);
}

/** A process's state for its row: 'busy', 'idle', 'stale' (a kernel idle long enough to be forgotten) or ''. */
export function processState(process: LiveProcess): string {
  if (!process.is_kernel) return "";
  if (process.state === "busy") return "busy";
  return process.forgotten ? "stale" : "idle";
}

/**
 * What a process is doing, in words: 'running a cell for 42 s', 'idle 6 min', 'idle 3 h 12 min, holds 1.2 GB' for a
 * kernel; 'this page's server' or '' for the rest.
 */
export function stateWords(process: LiveProcess, now: number): string {
  if (process.is_this_server) return "serves this page";
  if (!process.is_kernel) return "";
  if (process.state === "busy") {
    const running = secondsSince(process.busy_since, now);
    return running === null ? "running a cell" : `running a cell for ${spanWords(running)}`;
  }
  const idle = secondsSince(process.last_activity, now);
  const idleWords = idle === null ? "idle" : `idle ${spanWords(idle)}`;
  return process.forgotten ? `${idleWords}, holds ${humanSize(process.memory)}` : idleWords;
}

/** '61%', '0.4%', '—': a process's share of one vCPU, as top shows it. */
export function cpuWords(share: number | null): string {
  if (share === null) return "—";
  const percent = share * PERCENT;
  return percent < 1 && percent > 0 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

/** The history with `point` added (once: a point already there isn't added again), cut to the last `keepSeconds`. */
export function withPoint(history: MachinePoint[], point: MachinePoint | null, keepSeconds: number): MachinePoint[] {
  if (!point) return history;
  const last = history[history.length - 1];
  if (last && Date.parse(last.at) >= Date.parse(point.at)) return history;
  const since = Date.parse(point.at) - keepSeconds * SECOND;
  return [...history, point].filter((each) => Date.parse(each.at) >= since);
}

/** A run of the chart's points when a notebook kept the CPUs busy: where it starts, ends and peaks, and how long. */
export interface Burst {
  start: number;
  end: number;
  peak: number;
  notebook: string;
  seconds: number;
}

function burstAt(points: MachinePoint[], start: number, end: number): Burst {
  let peak = start;
  for (let index = start; index <= end; index += 1) {
    if ((points[index]?.cpu ?? 0) > (points[peak]?.cpu ?? 0)) peak = index;
  }
  const first = points[start] as MachinePoint;
  const last = points[end] as MachinePoint;
  const seconds = (Date.parse(last.at) - Date.parse(first.at)) / SECOND;
  return { start, end, peak, notebook: points[peak]?.busiest || first.busiest, seconds };
}

function isBusy(point: MachinePoint | undefined): boolean {
  return Boolean(point?.busiest) && (point?.cpu ?? 0) >= BURST_CPU;
}

/** The busiest run of work in the history the chart names ('churn-eda.ipynb ran a cell · 38 s'), or null. */
export function biggestBurst(points: MachinePoint[]): Burst | null {
  let best: Burst | null = null;
  let start = -1;
  for (let index = 0; index <= points.length; index += 1) {
    if (isBusy(points[index])) {
      if (start < 0) start = index;
      continue;
    }
    if (start >= 0 && index - start >= FEWEST_BURST_POINTS) {
      const burst = burstAt(points, start, index - 1);
      if (!best || (points[burst.peak]?.cpu ?? 0) > (points[best.peak]?.cpu ?? 0)) best = burst;
    }
    start = -1;
  }
  return best;
}

/** The burst's label: the notebook's file name and how long it ran. */
export function burstWords(burst: Burst): string {
  const name = burst.notebook.split("/").pop() || burst.notebook;
  return `${name} ran a cell · ${spanWords(burst.seconds)}`;
}

/** What the machine has cost since it started, ticking on from what the server read at `readAt` at its hourly price. */
export function costNow(cost: MachineCost, readAt: string, now: number): number | null {
  if (cost.since_start === null) return null;
  const gone = secondsSince(readAt, now) ?? 0;
  return cost.since_start + ((cost.hourly ?? 0) * gone) / HOUR;
}

/** '2 d 5 h 14 min': how long the machine has been up. */
export function uptimeWords(booted: string | null, now: number): string {
  const seconds = secondsSince(booted, now);
  if (seconds === null) return "";
  const days = Math.floor(seconds / DAY);
  const hours = Math.floor((seconds % DAY) / HOUR);
  const minutes = Math.floor((seconds % HOUR) / MINUTE);
  return [days ? `${days} d` : "", hours ? `${hours} h` : "", `${minutes} min`].filter(Boolean).join(" ");
}

/** The share of the disk free once every cache and trash listed is cleared, 0 to 1. */
export function freeAfterClearing(disk: MachineDisk): number {
  return disk.total ? (disk.free + clearableTotal(disk)) / disk.total : 0;
}

const FOLDER_COLOURS = [
  "var(--accent)",
  "color-mix(in srgb, var(--accent) 60%, var(--surface))",
  "color-mix(in srgb, var(--accent) 35%, var(--surface))",
  "color-mix(in srgb, var(--accent) 20%, var(--surface))",
];

/** Each part of the disk's colour: folders in the page's accent, darkest first, what's safe to clear in amber. */
export function partColours(parts: DiskPart[]): string[] {
  let folders = 0;
  return parts.map((part) => {
    if (part.kind === "clearable") return "var(--warn)";
    if (part.kind === "elsewhere") return "color-mix(in srgb, var(--ink) 28%, transparent)";
    if (part.kind === "free") return "transparent";
    const colour = FOLDER_COLOURS[Math.min(folders, FOLDER_COLOURS.length - 1)] as string;
    folders += 1;
    return colour;
  });
}

/** '/home/sagemaker-user/notebooks/x.ipynb' -> 'x.ipynb'. */
export function fileName(path: string): string {
  return path.split("/").pop() || path;
}

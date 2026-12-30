/**
 * What a lifecycle rule would do to a folder's files, worked out in the page from their ages (api/s3space.ts's AgeRow)
 * while its handles are dragged: the same sums as rule_effect() in s3/analysis/landscape.py. Pure, so Vitest checks it.
 */

import type { AgeRow, LifecycleRates } from "../api/s3space";
import { agePlace, OLDEST_DAYS } from "./ageScale";
import { type MenuGroup, type MenuOption, plainOption } from "./menu";
import { classWords } from "./ranked";

const GB = 1024 ** 3;
const MONTH_DAYS = 30;
const PER_MOVES = 1000;
const IA_FLOOR = 30;
const NO_RANK = 99;
const ARCHIVED = new Set(["GLACIER", "DEEP_ARCHIVE"]);
const INFREQUENT = new Set(["STANDARD_IA", "ONEZONE_IA"]);

export const RULE_CLASSES = [
  "STANDARD_IA",
  "INTELLIGENT_TIERING",
  "ONEZONE_IA",
  "GLACIER_IR",
  "GLACIER",
  "DEEP_ARCHIVE",
];

/** What reading a file back takes, and what else to know, per class a rule can move files to. */
export const CLASS_CATCH: Record<string, { reads: string; catch: string }> = {
  STANDARD_IA: { reads: "at once", catch: "$0.01 per GB read" },
  INTELLIGENT_TIERING: { reads: "at once", catch: "moves files itself, for a fee per file" },
  ONEZONE_IA: { reads: "at once", catch: "one data centre only" },
  GLACIER_IR: { reads: "at once", catch: "$0.03 per GB read" },
  GLACIER: { reads: "in minutes to hours", catch: "needs a restore first" },
  DEEP_ARCHIVE: { reads: "in 12 to 48 hours", catch: "needs a restore first" },
};

export const READ_AT_ONCE = "Files stay readable at once";
export const NEEDS_RESTORE = "Files need a restore before they're read";

/** The classes a rule can move files to, by whether a file can still be read at once, each with its price and catch. */
export function classMenu(rates: LifecycleRates): MenuGroup[] {
  const option = (name: string): MenuOption => {
    const price = rates.storage[name];
    const { reads, catch: toKnow } = CLASS_CATCH[name] ?? { reads: "", catch: "" };
    const isArchived = ARCHIVED.has(name);
    return {
      ...plainOption(name, classWords(name), price === undefined ? "" : `$${price}`),
      note: isArchived ? `Back ${reads}` : toKnow.charAt(0).toUpperCase() + toKnow.slice(1),
    };
  };
  return [
    { title: READ_AT_ONCE, options: RULE_CLASSES.filter((name) => !ARCHIVED.has(name)).map(option) },
    { title: NEEDS_RESTORE, options: [...ARCHIVED].map(option) },
  ];
}

export interface Rule {
  moveAfter: number | null;
  to: string;
  deleteAfter: number | null;
}

export interface Counted {
  files: number;
  size: number;
}

export interface RuleEffect {
  moved: Counted;
  deleted: Counted;
  tooSmall: Counted;
  before: number;
  after: number;
  once: number;
}

function add(counted: Counted, files: number, size: number): void {
  counted.files += files;
  counted.size += size;
}

function movedCost(files: number, size: number, to: string, rates: LifecycleRates): number {
  const price = rates.storage[to] ?? 0;
  if (!ARCHIVED.has(to)) return (size * price) / GB;
  const [atClass = 0, atStandard = 0] = rates.index_bytes;
  return ((size + files * atClass) * price + files * atStandard * (rates.storage.STANDARD ?? 0)) / GB;
}

type Fate = "deleted" | "moved" | "tooSmall" | "kept";

/** What a rule does today to files changed `days` ago in a class. */
export function fateOf(rule: Rule, days: number, storageClass: string, isSmall: boolean, rates: LifecycleRates): Fate {
  if (rule.deleteAfter !== null && days >= rule.deleteAfter) return "deleted";
  const isColder = (rates.order[storageClass] ?? NO_RANK) < (rates.order[rule.to] ?? 0);
  if (rule.moveAfter === null || days < rule.moveAfter || !isColder) return "kept";
  return isSmall ? "tooSmall" : "moved";
}

/** What the rule would move, delete, save and charge once, on today's files. */
export function ruleEffect(rows: AgeRow[], rule: Rule, rates: LifecycleRates): RuleEffect {
  const none = () => ({ files: 0, size: 0 });
  const effect: RuleEffect = { moved: none(), deleted: none(), tooSmall: none(), before: 0, after: 0, once: 0 };
  for (const [days, storageClass, isSmall, files, size, cost, costDays] of rows) {
    const fate = fateOf(rule, days, storageClass, Boolean(isSmall), rates);
    effect.before += cost;
    effect.after += fate === "deleted" ? 0 : fate === "moved" ? movedCost(files, size, rule.to, rates) : cost;
    if (fate === "kept") continue;
    add(effect[fate], files, size);
    if (fate === "tooSmall") continue;
    if (fate === "moved") effect.once += (files * (rates.moves[rule.to] ?? 0)) / PER_MOVES;
    const minimum = rates.minimum_days[storageClass] ?? 0;
    if (days < minimum) effect.once += (cost * minimum - costDays) / MONTH_DAYS;
  }
  return effect;
}

/** The rule as S3 would take it: not before a class's 30 days, and never deleting before it moves. */
export function allowed(rule: Rule): Rule {
  const floor = INFREQUENT.has(rule.to) ? IA_FLOOR : 1;
  const moveAfter = rule.moveAfter === null ? null : Math.max(floor, rule.moveAfter);
  const deleteAfter =
    rule.deleteAfter === null || moveAfter === null ? rule.deleteAfter : Math.max(moveAfter + 1, rule.deleteAfter);
  return { ...rule, moveAfter, deleteAfter };
}

/** Months until the one-time cost is saved back: 0 when there's none, null when the rule never saves. */
export function paysBackIn(effect: RuleEffect): number | null {
  const saving = effect.before - effect.after;
  if (saving <= 0) return null;
  return effect.once / saving;
}

export interface ClassOption {
  storageClass: string;
  effect: RuleEffect;
  saving: number;
}

/** The same rule to each class it could move files to, the most saved first. */
export function classOptions(rows: AgeRow[], rule: Rule, rates: LifecycleRates): ClassOption[] {
  const options = RULE_CLASSES.map((storageClass) => {
    const effect = ruleEffect(rows, allowed({ ...rule, to: storageClass }), rates);
    return { storageClass, effect, saving: effect.before - effect.after };
  });
  return options.sort((a, b) => b.saving - a.saving);
}

export interface AgeBar {
  /** The first and last days it covers, and its place on the age line, 0 to 1. */
  from: number;
  to: number;
  left: number;
  right: number;
  size: number;
  /** Bytes by what the rule does with them. */
  kept: number;
  moved: number;
  deleted: number;
}

const EDGES = [0, 1, 2, 4, 7, 11, 16, 23, 30, 42, 58, 75, 90, 120, 160, 210, 280, 365, 480, 630, 830, 1095, 1400];

/** The folder's bytes by age, in bars along the age line, each split by what the rule does with its files. */
export function ageBars(rows: AgeRow[], rule: Rule, rates: LifecycleRates): AgeBar[] {
  const bars = EDGES.map((from, index): AgeBar => {
    const to = EDGES[index + 1] ?? OLDEST_DAYS + 1;
    return { from, to, left: agePlace(from), right: agePlace(to), size: 0, kept: 0, moved: 0, deleted: 0 };
  });
  for (const [days, storageClass, isSmall, , size] of rows) {
    const bar = bars.findLast((each) => days >= each.from);
    if (!bar) continue;
    const fate = fateOf(rule, days, storageClass, Boolean(isSmall), rates);
    bar.size += size;
    bar[fate === "tooSmall" ? "kept" : fate] += size;
  }
  return bars;
}

/** The rule in the address: {move_after: '30', to: 'STANDARD_IA', delete_after: '365'}. */
export function ruleOptions(rule: Rule): Record<string, string> {
  const move: Record<string, string> =
    rule.moveAfter === null ? {} : { move_after: String(rule.moveAfter), to: rule.to };
  return rule.deleteAfter === null ? move : { ...move, delete_after: String(rule.deleteAfter) };
}

function daysOf(text: string | undefined): number | null {
  const days = Number(text);
  return text && Number.isInteger(days) && days > 0 ? days : null;
}

/** The rule an address holds, or null when it holds none. */
export function ruleOf(options: Record<string, string>): Rule | null {
  const moveAfter = daysOf(options.move_after);
  const deleteAfter = daysOf(options.delete_after);
  if (moveAfter === null && deleteAfter === null) return null;
  const to = options.to && RULE_CLASSES.includes(options.to) ? options.to : "STANDARD_IA";
  return allowed({ moveAfter, to, deleteAfter });
}

const TRIED_DAYS = [30, 60, 90, 180];

/**
 * The rule to start from: of those that move files to a class read at once, the one that saves the most in a year,
 * its one-time cost taken off, or a plain 30 days to Standard-IA when none saves.
 */
export function bestRule(rows: AgeRow[], rates: LifecycleRates): Rule {
  let best: Rule = { moveAfter: 30, to: "STANDARD_IA", deleteAfter: null };
  let most = 0;
  for (const to of ["STANDARD_IA", "GLACIER_IR"]) {
    for (const moveAfter of TRIED_DAYS) {
      const effect = ruleEffect(rows, { moveAfter, to, deleteAfter: null }, rates);
      const saved = (effect.before - effect.after) * 12 - effect.once;
      if (saved > most + 0.01) {
        most = saved;
        best = { moveAfter, to, deleteAfter: null };
      }
    }
  }
  return best;
}

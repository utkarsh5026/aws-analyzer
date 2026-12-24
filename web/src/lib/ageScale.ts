/**
 * Days as a place on a line from today to five years, each step back in time given less room than the one before (a
 * logarithm), so last week and last year both have some. Handles dragged along it land on round numbers of days. Pure.
 */

export const OLDEST_DAYS = 1825;
const LOG_TOP = Math.log1p(OLDEST_DAYS);
const YEAR = 365;
const MONTH = 30;

/** The ages an axis names, nearest first. */
export const AGE_TICKS: { days: number; label: string }[] = [
  { days: 0, label: "today" },
  { days: 7, label: "1 week" },
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 365, label: "1 year" },
  { days: 1095, label: "3 years" },
  { days: OLDEST_DAYS, label: "5 years" },
];

/** 0 days -> 0, 5 years or more -> 1. */
export function agePlace(days: number): number {
  return Math.log1p(Math.min(Math.max(0, days), OLDEST_DAYS)) / LOG_TOP;
}

function stepAt(days: number): number {
  if (days < MONTH) return 1;
  if (days < 180) return 5;
  if (days < YEAR) return MONTH;
  return YEAR / 5;
}

function rounded(days: number): number {
  const step = stepAt(days);
  return Math.round(days / step) * step;
}

/** The round number of days at a place on the line, 1 at least. */
export function daysAt(place: number): number {
  const days = Math.expm1(Math.min(1, Math.max(0, place)) * LOG_TOP);
  return Math.min(OLDEST_DAYS, Math.max(1, rounded(days)));
}

/** A step back or towards today from a number of days, as an arrow key moves a handle. */
export function stepped(days: number, direction: 1 | -1): number {
  const step = stepAt(direction < 0 ? days - 1 : days);
  return Math.min(OLDEST_DAYS, Math.max(1, days + direction * step));
}

/** 1 -> '1 day', 45 -> '45 days', 730 -> '2 years', 1825 -> '5 years'. */
export function daysWords(days: number): string {
  if (days >= YEAR && days % YEAR === 0) return days === YEAR ? "1 year" : `${days / YEAR} years`;
  return days === 1 ? "1 day" : `${days.toLocaleString("en-US")} days`;
}

/** An average age in a word or two: 0.4 -> 'today', 45 -> '6 weeks', 800 -> '2.2 years'. */
export function ageWords(days: number): string {
  if (days < 1) return "today";
  if (days < 14) return `${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  if (days < 2 * YEAR) return `${Math.round(days / 30.4)} months`;
  return `${(days / YEAR).toFixed(1).replace(".0", "")} years`;
}

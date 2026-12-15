/** How long ago something was read, in the words the page uses. */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR_MINUTES = 60;

/** 'just now', '4 min ago', '2 h ago': how long ago `iso` was. */
export function readAgo(iso: string, now = Date.now()): string {
  const gone = now - Date.parse(iso);
  if (Number.isNaN(gone) || gone < MINUTE) return "just now";
  const minutes = Math.round(gone / MINUTE);
  return minutes < HOUR_MINUTES ? `${minutes} min ago` : `${Math.round(minutes / HOUR_MINUTES)} h ago`;
}

const DAY_HOURS = 24;
const MONTH_DAYS = 30;
const YEAR_DAYS = 365;

/**
 * 'just now', '12 min ago', '5 h ago', '3 d ago', '4 mo ago', '2 y ago': how long ago a file changed (`iso`), '' without
 * a time. Each unit is counted down to the whole one, so a file 59 minutes old is '59 min ago', never '1 h ago'.
 */
export function changedAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const gone = now - Date.parse(iso);
  if (Number.isNaN(gone)) return "";
  const minutes = gone / MINUTE;
  if (minutes < 1) return "just now";
  if (minutes < HOUR_MINUTES) return `${Math.floor(minutes)} min ago`;
  const hours = minutes / HOUR_MINUTES;
  if (hours < DAY_HOURS) return `${Math.floor(hours)} h ago`;
  const days = hours / DAY_HOURS;
  if (days < MONTH_DAYS) return `${Math.floor(days)} d ago`;
  if (days < YEAR_DAYS) return `${Math.floor(days / MONTH_DAYS)} mo ago`;
  return `${Math.floor(days / YEAR_DAYS)} y ago`;
}

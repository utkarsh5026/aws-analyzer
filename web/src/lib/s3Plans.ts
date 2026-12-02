/**
 * The pure side of the S3 page's plans: amounts of money and lengths of time in words, an archive class's name, and
 * the save-as-file name of a script.
 */

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;
const CENT = 0.01;
const THOUSAND = 1000;

export const CLASS_NAMES: Record<string, string> = {
  GLACIER: "Glacier Flexible Retrieval",
  DEEP_ARCHIVE: "Glacier Deep Archive",
};

/** 12.345 -> '$12.35', 0.004 -> '<$0.01', 0 -> '$0.00', 12345.6 -> '$12,346' (as the reports write it). */
export function money(usd: number): string {
  if (usd > 0 && usd < CENT) return "<$0.01";
  if (usd >= THOUSAND) return `$${Math.round(usd).toLocaleString("en-US")}`;
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function counted(amount: number, word: string): string {
  return `${amount} ${word}${amount === 1 ? "" : "s"}`;
}

/** 2820 -> '47 minutes', 7200 -> '2 hours', 5400 -> '1 hour 30 minutes', 604800 -> '7 days', 0 -> 'no time'. */
export function lifetimeWords(seconds: number): string {
  if (seconds <= 0) return "no time";
  if (seconds < HOUR) return counted(Math.max(1, Math.floor(seconds / MINUTE)), "minute");
  if (seconds < DAY) {
    const hours = Math.floor(seconds / HOUR);
    const minutes = Math.floor((seconds % HOUR) / MINUTE);
    return minutes ? `${counted(hours, "hour")} ${counted(minutes, "minute")}` : counted(hours, "hour");
  }
  return counted(Math.floor(seconds / DAY), "day");
}

/** An ISO time as a short local time: 'today 14:51', 'tomorrow 09:00', or '8 Dec, 14:51'. */
export function clockWords(iso: string, now = new Date()): string {
  const moment = new Date(iso);
  if (Number.isNaN(moment.getTime())) return iso;
  const time = moment.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const days = dayNumber(moment) - dayNumber(now);
  if (days === 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  const date = moment.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${date}, ${time}`;
}

function dayNumber(moment: Date): number {
  return Math.floor((moment.getTime() - moment.getTimezoneOffset() * MINUTE * THOUSAND) / (DAY * THOUSAND));
}

/** A file's restore state in words: 'Archived', 'Restoring…', 'Readable until 8 Dec, 00:00'. */
export function restoreStateWords(state: string, until: string | null, now = new Date()): string {
  if (state === "restoring") return "Restoring…";
  if (state === "restored") return until ? `Readable until ${clockWords(until, now)}` : "Readable";
  return "Archived";
}

/** 'restore-demo-lake-archive.sh' as given, or a safe one when the server's is empty. */
export function scriptName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "-") || "restore.sh";
}

/** What couldn't be read, in words: {kms: 'AccessDenied'} -> ' Couldn't read: kms (AccessDenied).', {} -> ''. */
export function unreadWords(errors: Record<string, string>): string {
  const parts = Object.entries(errors).map(([part, code]) => `${part} (${code})`);
  return parts.length ? ` Couldn't read: ${parts.join(", ")}.` : "";
}

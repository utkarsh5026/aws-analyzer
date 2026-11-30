/**
 * What the S3 browser's Details tab says about a file from its listing alone, with no request: its name, what kind of
 * file it is, when it last changed, how it's stored and where it is. Pure, so Vitest checks it.
 */

import type { BrowsedEntry } from "../api/types";
import { changedAgo } from "./ago";
import { kindOf, kindWords } from "./fileKinds";

export interface FileFact {
  label: string;
  value: string;
  /** Shown in code, with a button that copies it. */
  copies?: boolean;
}

const S3_PREFIX = "s3://";

/** 'demo-lake' from 's3://demo-lake/curated/a.csv'. */
export function bucketOf(uri: string): string {
  return uri.startsWith(S3_PREFIX) ? (uri.slice(S3_PREFIX.length).split("/")[0] ?? "") : "";
}

/** 'CSV · Table', or the kind alone for a file with no type. */
export function typeWords(entry: Pick<BrowsedEntry, "kind" | "type">): string {
  const kind = kindWords(kindOf(entry));
  return entry.type ? `${entry.type.toUpperCase()} · ${kind}` : kind;
}

/** '30 Nov 2026, 09:39 UTC', in the browser's time zone (or `zone`); the text as given when it isn't a time. */
export function dateTimeWords(iso: string, zone?: string): string {
  const moment = new Date(iso);
  if (Number.isNaN(moment.getTime())) return iso;
  return moment.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  });
}

/** '30 Nov 2026, 09:39 UTC (3 h ago)': when a file changed, with how long ago. */
export function modifiedWords(iso: string | null, now = Date.now(), zone?: string): string {
  if (!iso) return "Not known";
  const when = dateTimeWords(iso, zone);
  const ago = changedAgo(iso, now);
  return ago && when !== iso ? `${when} (${ago})` : when;
}

const DAY_MS = 24 * 3600 * 1000;
const MONTH_DAYS = 30;
const YEAR_DAYS = 365;

/** 'in 5 d', 'in 3 mo', 'in 2 y' for a time to come; 'now' for one past or a time it can't read. */
export function untilWords(iso: string, now = Date.now()): string {
  const days = (Date.parse(iso) - now) / DAY_MS;
  if (Number.isNaN(days) || days <= 0) return "now";
  if (days < 1) return "today";
  if (days < MONTH_DAYS) return `in ${Math.floor(days)} d`;
  if (days < YEAR_DAYS) return `in ${Math.floor(days / MONTH_DAYS)} mo`;
  return `in ${Math.floor(days / YEAR_DAYS)} y`;
}

/** The facts the Details tab lists from the listing, in order (how S3 keeps it comes from S3's own answer). */
export function fileFacts(entry: BrowsedEntry, now = Date.now(), zone?: string): FileFact[] {
  return [
    { label: "Name", value: entry.name },
    { label: "Type", value: typeWords(entry) },
    { label: "Last modified", value: modifiedWords(entry.modified, now, zone) },
    { label: "Bucket", value: bucketOf(entry.uri), copies: true },
    { label: "Key", value: entry.key, copies: true },
    { label: "S3 path", value: entry.uri, copies: true },
  ];
}

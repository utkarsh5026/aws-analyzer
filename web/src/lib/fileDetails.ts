/**
 * What the S3 browser's Details tab says about a file from its listing alone, with no request: its name, what kind of
 * file it is, its size, when it last changed, how it's stored and where it is. Pure, so Vitest checks it.
 */

import type { BrowsedEntry } from "../api/types";
import { changedAgo } from "./ago";
import { kindOf, kindWords } from "./fileKinds";
import { humanSize } from "./progress";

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

/** '1.5 KB (1,536 bytes)'. */
export function sizeWords(size: number | null): string {
  if (size === null) return "Not known";
  const bytes = `${size.toLocaleString("en-US")} byte${size === 1 ? "" : "s"}`;
  return size < 1024 ? bytes : `${humanSize(size)} (${bytes})`;
}

/** '30 Nov 2026, 09:39 (3 h ago)', in the browser's time zone. */
export function modifiedWords(iso: string | null, now = Date.now(), zone?: string): string {
  if (!iso) return "Not known";
  const moment = new Date(iso);
  if (Number.isNaN(moment.getTime())) return iso;
  const when = moment.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  });
  const ago = changedAgo(iso, now);
  return ago ? `${when} (${ago})` : when;
}

/** 'Standard', 'Glacier ir' ...: S3's storage class in words, saying when it needs a restore. */
function storageWords(entry: BrowsedEntry): string {
  const words = (entry.storage_class || "STANDARD").replaceAll("_", " ").toLowerCase();
  const said = words.charAt(0).toUpperCase() + words.slice(1);
  return entry.archived ? `${said} (needs a restore before it can be read)` : said;
}

/** The facts the Details tab lists, in order. */
export function fileFacts(entry: BrowsedEntry, now = Date.now(), zone?: string): FileFact[] {
  return [
    { label: "Name", value: entry.name },
    { label: "Type", value: typeWords(entry) },
    { label: "Size", value: sizeWords(entry.size) },
    { label: "Last modified", value: modifiedWords(entry.modified, now, zone) },
    { label: "Storage class", value: storageWords(entry) },
    { label: "Bucket", value: bucketOf(entry.uri), copies: true },
    { label: "Key", value: entry.key, copies: true },
    { label: "S3 path", value: entry.uri, copies: true },
  ];
}

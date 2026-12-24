/**
 * An S3 file's own page (`#/s3/@file/<bucket>/<key>?tab=head`): its address, the look at the file it's on (Preview,
 * Details, Versions or Share link, as the panel beside the list has them), and the folders above it.
 */

import { S3 } from "./bucketPages";
import { parentUri } from "./folder";
import { pageRoute } from "./route";

export const FILE_KIND = "file";

const S3_PREFIX = "s3://";
const LOOKS = ["page", "head", "history", "share"] as const;

/** What's shown of a file: its preview, what S3 knows about it, its versions, or a link to share. */
export type FileLook = (typeof LOOKS)[number];

/** What a tab's name adds for each look but the preview: 'customers.csv · details'. */
const LOOK_WORDS: Record<FileLook, string> = {
  page: "",
  head: "details",
  history: "versions",
  share: "share link",
};

/** One step of the path to a file: its bucket, then each folder. */
export interface FolderStep {
  label: string;
  uri: string;
}

/** A file's own page, on the look given (its preview, unless said). */
export function filePage(uri: string, look: FileLook = "page"): string {
  return pageRoute(S3, FILE_KIND, uri.slice(S3_PREFIX.length), look === "page" ? {} : { tab: look });
}

/** The s3:// path a file page's name stands for: 'demo-lake/raw/a.csv' -> 's3://demo-lake/raw/a.csv'. */
export function uriOfPage(name: string): string {
  return `${S3_PREFIX}${name}`;
}

/** The look an address names, the preview when it names none or one there isn't. */
export function lookOfPage(args: Record<string, string>): FileLook {
  return LOOKS.find((look) => look === args.tab) ?? "page";
}

/** What a file's tab is called: its name, and the look it's on when that isn't the preview. */
export function fileTabLabel(name: string, args: Record<string, string>): string {
  const fileName = name.split("/").at(-1) || name;
  const words = LOOK_WORDS[lookOfPage(args)];
  return words ? `${fileName} · ${words}` : fileName;
}

/** The bucket and folders a file is in, from the top: s3://b/x/y/a.csv -> b, x, y. */
export function foldersAbove(uri: string): FolderStep[] {
  const steps: FolderStep[] = [];
  for (let folder = parentUri(uri); folder; folder = parentUri(folder)) {
    steps.unshift({ label: folder.replace(/\/$/, "").split("/").at(-1) ?? folder, uri: folder });
  }
  return steps;
}

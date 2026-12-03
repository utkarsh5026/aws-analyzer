/**
 * The pure side of the S3 blocks' components (S3.tsx), checked by Vitest: a picture's data: address (only for an image
 * type a browser draws), a document's items grouped into lists, a bucket's share of the space as a bar's width, and a
 * PDF page's neighbours for the full-size view.
 */

import type { FlowItem, PagesBlock, Picture } from "./s3Types";

const IMAGE_TYPE = /^image\/[\w.+-]+$/;
const PERCENT = 100;
const SLIVER = 1;

/** A picture's data: address, or '' when its type isn't an image type the page may draw. */
export function pictureSource(mime: string, data: string): string {
  if (!data || !IMAGE_TYPE.test(mime)) return "";
  return `data:${mime};base64,${data}`;
}

/** The address of a document's picture, '' when a browser can't show it. */
export function pictureOf(picture: Picture): string {
  return pictureSource(picture.mime, picture.data);
}

/** A run of a document's items: one item, or the list items that follow each other, drawn as one list. */
export type FlowGroup = { list: false; item: FlowItem } | { list: true; items: FlowItem[] };

/** A document's items with each run of list items gathered into one list. */
export function groupFlow(items: FlowItem[]): FlowGroup[] {
  const groups: FlowGroup[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (item.role !== "li") {
      groups.push({ list: false, item });
    } else if (last?.list) {
      last.items.push(item);
    } else {
      groups.push({ list: true, items: [item] });
    }
  }
  return groups;
}

/** A share of a whole (0 to 1) as a bar's CSS width: at least a sliver when it holds anything. */
export function barWidth(share: number): string {
  if (!(share > 0)) return "0%";
  return `${Math.max(share * PERCENT, SLIVER).toFixed(1)}%`;
}

/** A heading's level for a document's 'title', 'h1', 'h2'... (0 for the title, at most 3). */
export function headingLevel(role: string): number {
  if (role === "title") return 0;
  const level = Number.parseInt(role.slice(1), 10);
  return Number.isFinite(level) ? Math.min(Math.max(level, 1), 3) : 3;
}

/** Whether a document's item is a heading ('title', 'h1'...). */
export function isHeading(role: string): boolean {
  return role === "title" || /^h\d+$/.test(role);
}

/** The page shown after a step of ‹ (-1) or › (+1) from `at`, kept within the `count` pages. */
export function stepPage(at: number, step: number, count: number): number {
  return Math.min(Math.max(at + step, 0), Math.max(count - 1, 0));
}

/** Each amount's share of their total (0 to 1); all 0 when the total is 0. */
export function sharesOf(amounts: number[]): number[] {
  const total = amounts.reduce((sum, amount) => sum + Math.max(amount, 0), 0);
  return amounts.map((amount) => (total > 0 ? Math.max(amount, 0) / total : 0));
}

/** A share as people read it: '62%', '<1%' for a sliver, '0%' for none. */
export function percentText(share: number): string {
  if (!(share > 0)) return "0%";
  return share < 0.01 ? "<1%" : `${Math.round(share * PERCENT)}%`;
}

/** Every page picture a report's blocks hold, in order: what the full-size viewer steps through. */
export function reportPictures(blocks: { kind: string }[]): Picture[] {
  return blocks.flatMap((block) => (block.kind === "pages" ? (block as unknown as PagesBlock).pictures : []));
}

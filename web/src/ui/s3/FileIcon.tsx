/**
 * A bucket's, folder's or file's icon in the S3 browser: a line drawing (Lucide) for what kind of file it is, in that
 * kind's colour (`aa-ft-<kind>` in the stylesheet, lighter on a dark page), named in its tooltip.
 */

import type { LucideIcon } from "lucide-preact";
import {
  Cylinder,
  File,
  FileArchive,
  FileBox,
  FileBraces,
  FileCode,
  FileDigit,
  FileImage,
  FilePlay,
  FileText,
  FileVolume,
  Folder,
  Logs,
  Notebook,
  Presentation,
  Sheet,
  Table2,
} from "lucide-preact";
import { type FileKind, kindWords } from "../../lib/fileKinds";

const FT = [
  "aa-ft tw:inline-flex tw:flex-none tw:items-center tw:justify-center tw:[color:var(--ft-text)]",
  "tw:[&_svg]:block tw:[:where(&).aa-ft-bucket]:[color:var(--ft-bucket)]",
  "tw:[:where(&).aa-ft-folder]:[color:var(--ft-folder)]",
  "tw:[:where(&).aa-ft-folder_svg]:fill-accent-soft tw:[:where(&).aa-ft-table]:[color:var(--ft-table)]",
  "tw:[:where(&).aa-ft-sheet]:[color:var(--ft-sheet)] tw:[:where(&).aa-ft-data]:[color:var(--ft-data)]",
  "tw:[:where(&).aa-ft-image]:[color:var(--ft-image)]",
  "tw:[:where(&).aa-ft-audio]:[color:var(--ft-media)]",
  "tw:[:where(&).aa-ft-video]:[color:var(--ft-media)]",
  "tw:[:where(&).aa-ft-archive]:[color:var(--ft-archive)]",
  "tw:[:where(&).aa-ft-model]:[color:var(--ft-model)]",
  "tw:[:where(&).aa-ft-array]:[color:var(--ft-array)] tw:[:where(&).aa-ft-pdf]:[color:var(--ft-pdf)]",
  "tw:[:where(&).aa-ft-document]:[color:var(--ft-document)]",
  "tw:[:where(&).aa-ft-slides]:[color:var(--ft-slides)]",
  "tw:[:where(&).aa-ft-notebook]:[color:var(--ft-model)]",
  "tw:[:where(&).aa-ft-code]:[color:var(--ft-code)] tw:[:where(&).aa-ft-log]:[color:var(--ft-text)]",
  "tw:[:where(&).aa-ft-text]:[color:var(--ft-text)] tw:[:where(&).aa-ft-file]:[color:var(--ft-text)]",
  "tw:[.aa-s3-row_&]:w-4.5 tw:[.aa-s3-row.aa-cold_&]:opacity-55 tw:[.aa-chip_&]:-ml-0.5",
  "tw:[.aa-chip.aa-on_&]:text-inherit tw:[.aa-s3-panel-head_&]:w-7 tw:[.aa-s3-panel-head_&]:h-7",
  "tw:[.aa-s3-panel-head_&]:flex-none tw:[.aa-s3-panel-head_&]:rounded-[7px]",
  "tw:[.aa-s3-panel-head_&]:bg-surface tw:[.aa-s3-panel-head_&]:border",
  "tw:[.aa-s3-panel-head_&]:border-line",
].join(" ");

const ICON_OF_KIND: Record<FileKind, LucideIcon> = {
  bucket: Cylinder,
  folder: Folder,
  table: Table2,
  sheet: Sheet,
  data: FileBraces,
  image: FileImage,
  audio: FileVolume,
  video: FilePlay,
  archive: FileArchive,
  model: FileBox,
  array: FileDigit,
  pdf: FileText,
  document: FileText,
  slides: Presentation,
  notebook: Notebook,
  code: FileCode,
  log: Logs,
  text: FileText,
  file: File,
};

const ICON_SIZE = 16;
const LINE_WIDTH = 1.75;

/** The icon for a kind of file, `size` pixels square. */
export function FileIcon({ kind, size = ICON_SIZE }: { kind: FileKind; size?: number }) {
  const Icon = ICON_OF_KIND[kind];
  return (
    <span class={`${FT} aa-ft-${kind}`} title={kindWords(kind)}>
      <Icon size={size} strokeWidth={LINE_WIDTH} aria-hidden="true" />
    </span>
  );
}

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
    <span class={`aa-ft aa-ft-${kind}`} title={kindWords(kind)}>
      <Icon size={size} strokeWidth={LINE_WIDTH} aria-hidden="true" />
    </span>
  );
}

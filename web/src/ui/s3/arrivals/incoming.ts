/**
 * The files someone picked, dropped or pasted, read from the browser: folders are walked, so each file keeps its path,
 * and an archive is looked inside of so it can be unpacked. Nothing is sent, and no file's bytes are read but an
 * archive's list of files.
 */

import { type Archive, CantOpen, isArchive, MOST_FILES, openArchive } from "../../../lib/archive";
import type { Source } from "./transfers";

export interface LocalFile {
  path: string;
  size: number;
  source: Source;
}

/** Things added together: loose files, or one archive with what's inside. */
export interface Batch {
  id: number;
  files: LocalFile[];
  packed: PackedBatch | null;
}

export interface PackedBatch {
  file: File;
  /** What's inside, or null with `cant` saying why it goes as one file. */
  archive: Archive | null;
  cant: string;
  isUnpacked: boolean;
  /** Whether its files go into a folder of their own. */
  isWrapped: boolean;
}

export class TooMany extends Error {}

const TOO_MANY = `That's over ${MOST_FILES.toLocaleString("en-US")} files, more than the page can lay out. Use \`aws s3 sync\` for a folder this big, or add a part of it.`;
const PASTED_NAME = /^image\.(png|jpe?g|gif|webp)$/i;

let nextId = 1;

function local(file: File, path: string): LocalFile {
  return { path, size: file.size, source: file };
}

function entriesOf(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const found: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries((entries) => {
        if (!entries.length) return resolve(found);
        found.push(...entries);
        next();
      }, reject);
    next();
  });
}

async function walk(entry: FileSystemEntry, found: LocalFile[]): Promise<void> {
  if (found.length > MOST_FILES) throw new TooMany(TOO_MANY);
  const path = entry.fullPath.replace(/^\//, "");
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    found.push(local(file, path));
    return;
  }
  for (const inside of await entriesOf(entry as FileSystemDirectoryEntry)) await walk(inside, found);
}

/**
 * What was dropped, folders walked. The browser empties a drop as soon as its event is over, so everything is taken
 * from it before the first wait.
 */
export async function filesFromDrop(data: DataTransfer): Promise<LocalFile[]> {
  const entries = [...data.items].filter((item) => item.kind === "file").map((item) => item.webkitGetAsEntry());
  const plain = [...data.files].map((file) => local(file, file.name));
  if (!entries.length || entries.includes(null)) return plain;
  const found: LocalFile[] = [];
  for (const entry of entries) if (entry) await walk(entry, found);
  return found;
}

/** What a file or folder box holds: a folder's files keep the folder in their path. */
export function filesFromBox(files: FileList): LocalFile[] {
  return [...files].map((file) => local(file, file.webkitRelativePath || file.name));
}

/** What was pasted: a picture from the clipboard is always called image.png, so it's named by when. */
export function filesFromPaste(files: FileList, now: Date): LocalFile[] {
  const stamp = now.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");
  return [...files].map((file) => {
    const ending = PASTED_NAME.exec(file.name)?.[1];
    return local(file, ending ? `pasted-${stamp}.${ending}` : file.name);
  });
}

async function packedBatch(file: File): Promise<PackedBatch> {
  try {
    const archive = await openArchive(file);
    return { file, archive, cant: "", isUnpacked: true, isWrapped: false };
  } catch (error) {
    const cant = error instanceof CantOpen ? error.message : "It couldn't be read";
    return { file, archive: null, cant, isUnpacked: false, isWrapped: false };
  }
}

/** The files as batches: each archive on its own, the rest together. */
export async function batchesOf(files: LocalFile[]): Promise<Batch[]> {
  if (files.length > MOST_FILES) throw new TooMany(TOO_MANY);
  const isOwnArchive = (file: LocalFile) =>
    file.source instanceof File && !file.path.includes("/") && isArchive(file.path);
  const loose = files.filter((file) => !isOwnArchive(file));
  const batches: Batch[] = loose.length ? [{ id: nextId++, files: loose, packed: null }] : [];
  for (const file of files.filter(isOwnArchive)) {
    batches.push({ id: nextId++, files: [file], packed: await packedBatch(file.source as File) });
  }
  return batches;
}

/** The files a batch sends as it's set: an unpacked archive's files, else its own. */
export function sentBy(batch: Batch): LocalFile[] {
  const { packed } = batch;
  if (!packed?.archive || !packed.isUnpacked) return batch.files;
  const folder = packed.isWrapped ? `${packed.archive.folder}/` : "";
  return packed.archive.files.map((file) => ({ path: folder + file.path, size: file.size, source: file.bytes }));
}

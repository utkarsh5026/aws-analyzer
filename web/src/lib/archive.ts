/**
 * Looking inside a .zip, .tar, .tar.gz or .tgz in the browser: its files as a list before anything is sent, and each
 * file's bytes as they're needed, so nothing is unpacked on the notebook's disk. What can't be opened (a password, a
 * damaged list, a kind this doesn't read) says why, and the archive then goes as the one file it is.
 *
 * An archive is untrusted: a path that would land outside its folder, and every link, is left out and counted; how
 * many files and bytes it may hold is capped; and a file that unpacks to more than it said, or to other bytes, fails.
 */

const ARCHIVE_NAME = /\.(zip|tar|tar\.gz|tgz)$/i;
export const MOST_FILES = 10_000;
export const MOST_UNPACKED = 50 * 1024 ** 3;
/** A .tar.gz has no list of its files, so it's undone whole first (the browser keeps it on disk when it's big). */
export const MOST_GUNZIPPED = 2 * 1024 ** 3;

const ZIP_END = 0x06054b50;
const ZIP64_END = 0x06064b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP_ENTRY = 0x02014b50;
const ZIP_LOCAL = 0x04034b50;
const ZIP_END_BYTES = 22;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP_ENTRY_BYTES = 46;
const ZIP_LOCAL_BYTES = 30;
const ZIP_COMMENT_MOST = 65_535;
const ZIP_LIST_MOST = 64 * 1024 ** 2;
const FULL_32 = 0xffffffff;
const STORED = 0;
const DEFLATED = 8;
const NEEDS_PASSWORD = 1;
const NAME_IS_UTF8 = 0x800;
const LINK_MODE = 0xa000;
const MODE_KIND = 0xf000;
const TAR_BLOCK = 512;

export interface PackedFile {
  path: string;
  size: number;
  /** Its bytes, unpacked as they're read; throws when they aren't what the archive said. */
  bytes: () => AsyncGenerator<Uint8Array<ArrayBuffer>>;
}

export interface Archive {
  name: string;
  size: number;
  files: PackedFile[];
  /** Files left out: paths pointing outside the archive, and links. */
  unsafe: number;
  /** The folder it makes when it goes into one of its own: the one inside it, else its name. */
  folder: string;
}

export class CantOpen extends Error {}

export function isArchive(name: string): boolean {
  return ARCHIVE_NAME.test(name);
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crcWith(crc: number, bytes: Uint8Array): number {
  let value = crc;
  for (const byte of bytes) value = (value >>> 8) ^ (CRC_TABLE[(value ^ byte) & 0xff] ?? 0);
  return value;
}

async function* chunksOf(stream: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

/** A safe path inside the archive, or '' for one that points outside it. */
export function safePath(path: string): string {
  const plain = path.replaceAll("\\", "/").replace(/^(\.\/)+/, "");
  const parts = plain.split("/");
  const isOutside = plain.startsWith("/") || /^[A-Za-z]:/.test(plain) || parts.includes("..");
  return isOutside ? "" : parts.filter((part) => part && part !== ".").join("/");
}

interface ZipEntry {
  path: string;
  size: number;
  packed: number;
  method: number;
  crc: number;
  offset: number;
  isLink: boolean;
}

async function viewOf(file: Blob, start: number, end: number): Promise<DataView<ArrayBuffer>> {
  return new DataView(await file.slice(start, end).arrayBuffer());
}

function lastMark(view: DataView, mark: number, bytes: number): number {
  for (let at = view.byteLength - bytes; at >= 0; at -= 1) if (view.getUint32(at, true) === mark) return at;
  return -1;
}

/** Where a zip's list of files is, and how long it is; a zip over 4 GB says so in a second place. */
async function zipList(file: Blob): Promise<{ offset: number; length: number }> {
  const start = Math.max(0, file.size - ZIP_COMMENT_MOST - ZIP_END_BYTES);
  const tail = await viewOf(file, start, file.size);
  const end = lastMark(tail, ZIP_END, ZIP_END_BYTES);
  if (end < 0) throw new CantOpen("It doesn't open as a zip");
  const found = { length: tail.getUint32(end + 12, true), offset: tail.getUint32(end + 16, true) };
  const locator = end - ZIP64_LOCATOR_BYTES;
  if (locator < 0 || tail.getUint32(locator, true) !== ZIP64_LOCATOR) return found;
  const at = Number(tail.getBigUint64(locator + 8, true));
  const big = await viewOf(file, at, at + 56);
  if (big.byteLength < 56 || big.getUint32(0, true) !== ZIP64_END) throw new CantOpen("Its list of files is damaged");
  return { length: Number(big.getBigUint64(40, true)), offset: Number(big.getBigUint64(48, true)) };
}

/** The sizes and offset a big file keeps in its extra field, for those that don't fit in 32 bits. */
function withBigNumbers(entry: ZipEntry, extra: DataView): ZipEntry {
  let at = 0;
  while (at + 4 <= extra.byteLength) {
    const length = extra.getUint16(at + 2, true);
    if (extra.getUint16(at, true) === 1) {
      let next = at + 4;
      const take = (value: number) => {
        if (value !== FULL_32) return value;
        next += 8;
        return Number(extra.getBigUint64(next - 8, true));
      };
      const size = take(entry.size);
      const packed = take(entry.packed);
      return { ...entry, size, packed, offset: take(entry.offset) };
    }
    at += 4 + length;
  }
  return entry;
}

function zipEntries(view: DataView<ArrayBuffer>): ZipEntry[] {
  const found: ZipEntry[] = [];
  const latin = new TextDecoder("latin1");
  const utf8 = new TextDecoder();
  let at = 0;
  while (at + ZIP_ENTRY_BYTES <= view.byteLength) {
    if (view.getUint32(at, true) !== ZIP_ENTRY) throw new CantOpen("Its list of files is damaged");
    const flags = view.getUint16(at + 8, true);
    if (flags & NEEDS_PASSWORD) throw new CantOpen("It needs a password");
    const [names, extras, comments] = [28, 30, 32].map((field) => view.getUint16(at + field, true)) as [
      number,
      number,
      number,
    ];
    const nameAt = at + ZIP_ENTRY_BYTES;
    const name = new Uint8Array(view.buffer, view.byteOffset + nameAt, names);
    const entry: ZipEntry = {
      path: (flags & NAME_IS_UTF8 ? utf8 : isUtf8(name) ? utf8 : latin).decode(name),
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      isLink: ((view.getUint32(at + 38, true) >>> 16) & MODE_KIND) === LINK_MODE,
      offset: view.getUint32(at + 42, true),
    };
    found.push(withBigNumbers(entry, new DataView(view.buffer, view.byteOffset + nameAt + names, extras)));
    at = nameAt + names + extras + comments;
  }
  return found;
}

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

async function* unzipped(file: Blob, entry: ZipEntry): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const head = await viewOf(file, entry.offset, entry.offset + ZIP_LOCAL_BYTES);
  const damaged = new CantOpen(`${entry.path} is damaged inside the zip`);
  if (head.byteLength < ZIP_LOCAL_BYTES || head.getUint32(0, true) !== ZIP_LOCAL) throw damaged;
  const start = entry.offset + ZIP_LOCAL_BYTES + head.getUint16(26, true) + head.getUint16(28, true);
  const packed = file.slice(start, start + entry.packed).stream();
  const stream = entry.method === STORED ? packed : packed.pipeThrough(new DecompressionStream("deflate-raw"));
  let size = 0;
  let crc = FULL_32;
  for await (const chunk of chunksOf(stream)) {
    size += chunk.length;
    if (size > entry.size) throw damaged;
    crc = crcWith(crc, chunk);
    yield chunk;
  }
  if (size !== entry.size || (crc ^ FULL_32) >>> 0 !== entry.crc) throw damaged;
}

interface Listed {
  files: PackedFile[];
  links: number;
}

async function listZip(file: Blob): Promise<Listed> {
  const { offset, length } = await zipList(file);
  if (length > ZIP_LIST_MOST) throw new CantOpen("It holds too many files to look inside");
  const entries = zipEntries(await viewOf(file, offset, offset + length));
  const unknown = entries.find((entry) => entry.method !== STORED && entry.method !== DEFLATED);
  if (unknown) throw new CantOpen("It's compressed in a way a browser can't open");
  const real = entries.filter((entry) => !entry.path.endsWith("/") && !entry.path.endsWith("\\"));
  const files = real
    .filter((entry) => !entry.isLink)
    .map((entry) => ({ path: entry.path, size: entry.size, bytes: () => unzipped(file, entry) }));
  return { files, links: real.length - files.length };
}

function textAt(block: Uint8Array, start: number, length: number): string {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end < 0 ? field : field.subarray(0, end));
}

function tarNumber(block: Uint8Array): number {
  const field = block.subarray(124, 136);
  if (((field[0] ?? 0) & 0x80) === 0) return Number.parseInt(textAt(block, 124, 12).trim() || "0", 8);
  return field.slice(1).reduce((total, byte) => total * 256 + byte, 0);
}

/** 'path' and 'size' from a pax header's lines ('21 path=long/name.csv'). */
export function paxFields(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^\d+ ([^=]+)=(.*)$/.exec(line);
    if (match?.[1]) found[match[1]] = match[2] ?? "";
  }
  return found;
}

const TAR_FILE = new Set(["0", "\0", "7"]);
const TAR_LINK = new Set(["1", "2"]);

async function listTar(tar: Blob): Promise<Listed> {
  const files: PackedFile[] = [];
  let links = 0;
  let at = 0;
  let said: Record<string, string> = {};
  while (at + TAR_BLOCK <= tar.size) {
    const block = new Uint8Array(await tar.slice(at, at + TAR_BLOCK).arrayBuffer());
    if (!block[0]) break;
    if (textAt(block, 257, 5) !== "ustar") throw new CantOpen("It doesn't open as a tar");
    const size = said.size ? Number(said.size) : tarNumber(block);
    if (!Number.isSafeInteger(size) || size < 0) throw new CantOpen("Its list of files is damaged");
    const type = String.fromCharCode(block[156] ?? 0);
    const start = at + TAR_BLOCK;
    at = start + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
    if (type === "x" || type === "L") {
      const text = await tar.slice(start, start + size).text();
      said = type === "x" ? { ...said, ...paxFields(text) } : { ...said, path: text.replace(/\0.*$/s, "") };
      continue;
    }
    if (type === "g") continue;
    if (start + size > tar.size && TAR_FILE.has(type)) throw new CantOpen("It ends in the middle of a file");
    const folder = textAt(block, 257, 6) === "ustar" ? textAt(block, 345, 155) : "";
    const path = said.path || (folder ? `${folder}/` : "") + textAt(block, 0, 100);
    said = {};
    if (TAR_LINK.has(type)) links += 1;
    if (!TAR_FILE.has(type) || path.endsWith("/")) continue;
    files.push({ path, size, bytes: () => chunksOf(tar.slice(start, start + size).stream()) });
    if (files.length > MOST_FILES) break;
  }
  return { files, links };
}

async function gunzipped(file: Blob): Promise<Blob> {
  const parts: Blob[] = [];
  let size = 0;
  try {
    for await (const chunk of chunksOf(file.stream().pipeThrough(new DecompressionStream("gzip")))) {
      size += chunk.length;
      if (size > MOST_GUNZIPPED) throw new CantOpen("It unpacks to over 2 GB, too big to look inside here");
      parts.push(new Blob([chunk]));
    }
  } catch (error) {
    throw error instanceof CantOpen ? error : new CantOpen("It doesn't open as a .tar.gz");
  }
  return new Blob(parts);
}

/** 'orders.tar.gz' -> 'orders'. */
export function archiveStem(name: string): string {
  return name.replace(ARCHIVE_NAME, "") || name;
}

/** The one folder every file is in, when there is one ('export/' in most zips), else ''. */
function onlyFolder(paths: string[]): string {
  const real = paths.filter((path) => !path.startsWith("__MACOSX/"));
  const tops = new Set(real.map((path) => (path.includes("/") ? path.split("/")[0] : "")));
  const [only] = tops;
  return tops.size === 1 && only ? only : "";
}

function laidOut(name: string, size: number, listed: Listed): Archive {
  const safe = listed.files.flatMap((file) => {
    const path = safePath(file.path);
    return path ? [{ ...file, path }] : [];
  });
  const top = onlyFolder(safe.map((file) => file.path));
  const files = safe.map((file) =>
    top && file.path.startsWith(`${top}/`) ? { ...file, path: file.path.slice(top.length + 1) } : file,
  );
  const unsafe = listed.files.length - safe.length + listed.links;
  return { name, size, files, unsafe, folder: top || archiveStem(name) };
}

/** An archive's files, or CantOpen saying why it goes as one file instead. */
export async function openArchive(file: File): Promise<Archive> {
  const isZip = /\.zip$/i.test(file.name);
  let listed: Listed;
  try {
    if (isZip) listed = await listZip(file);
    else listed = await listTar(/\.tar$/i.test(file.name) ? file : await gunzipped(file));
  } catch (error) {
    throw error instanceof CantOpen ? error : new CantOpen("Its list of files is damaged");
  }
  if (!listed.files.length) throw new CantOpen("There are no files in it");
  if (listed.files.length > MOST_FILES) throw new CantOpen("It holds over 10,000 files, too many to lay out here");
  const unpacked = listed.files.reduce((total, each) => total + each.size, 0);
  if (unpacked > MOST_UNPACKED) throw new CantOpen("It unpacks to over 50 GB, too much to lay out here");
  return laidOut(file.name, file.size, listed);
}

/**
 * How the S3 browser previews a file in the page: which preview it gets from its type and name, and the reading
 * that turns its first bytes into rows or a value (delimited text, JSON, JSON Lines). Pure, so Vitest checks it.
 * A Word file (.docx) is laid out as pages by docx-preview, the way the browser shows a PDF. What the page can't read
 * itself (an old .doc, PowerPoint, Avro, NumPy, Excel, a Parquet file compressed in a way hyparquet can't undo) says
 * so, with a download.
 */

export type PreviewKind =
  | "table"
  | "parquet"
  | "json"
  | "jsonl"
  | "text"
  | "image"
  | "audio"
  | "video"
  | "pdf"
  | "word"
  | "report";

export interface Rows {
  columns: string[];
  rows: string[][];
}

const SEPARATORS: Record<string, string> = { csv: ",", tsv: "\t", tab: "\t", psv: "|" };
const TEXT_TYPES = new Set([
  "txt",
  "md",
  "rst",
  "log",
  "out",
  "err",
  "yaml",
  "toml",
  "xml",
  "ini",
  "cfg",
  "conf",
  "env",
  "properties",
  "py",
  "js",
  "ts",
  "sql",
  "sh",
  "r",
  "scala",
  "java",
  "go",
  "rs",
  "c",
  "cpp",
  "rb",
  "html",
  "css",
  "svg",
]);
const SHOWN = new Set(["image", "audio", "video", "pdf"]);
const MEDIA_OF_TYPE: Record<string, PreviewKind> = {
  png: "image",
  jpg: "image",
  gif: "image",
  webp: "image",
  bmp: "image",
  svg: "image",
  ico: "image",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  flac: "audio",
  m4a: "audio",
  aac: "audio",
  mp4: "video",
  m4v: "video",
  webm: "video",
  mov: "video",
  pdf: "pdf",
};
const WORD_TYPES = new Set(["docx", "docm", "dotx", "dotm"]);
const SAFE_LINK = /^(https?:|mailto:)/i;
const COMPRESSED = /\.(gz|gzip)$/i;
const OTHER_COMPRESSION = /\.(bz2|xz|zst|zstd|snappy|lz4|z)$/i;
const JSON_LINES_CHECKED = 20;
const NAMES_OF_TEXT = new Set(["readme", "license", "makefile", "dockerfile", "_success"]);

const SAME_TYPE: Record<string, string> = { jpeg: "jpg", yml: "yaml", tif: "tiff", htm: "html" };
const COMPRESSION_ENDING = /\.(gz|gzip|bz2|xz|zst|zstd|snappy|lz4|z)$/i;

/**
 * A file's type from its name alone ('a.CSV.gz' -> 'csv'), for a file the page hasn't listed yet; a listed file's
 * type comes from the server, which counts types the same way.
 */
export function typeOfName(name: string): string {
  const bare = name.toLowerCase().replace(COMPRESSION_ENDING, "");
  const dot = bare.lastIndexOf(".");
  if (dot <= 0) return "";
  const type = bare.slice(dot + 1);
  return SAME_TYPE[type] ?? type;
}

/** Whether a file is gzip-compressed (the browser undoes gzip itself: DecompressionStream). */
export function isGzipped(name: string): boolean {
  return COMPRESSED.test(name);
}

function mediaKind(type: string, name: string): PreviewKind | undefined {
  const kind = MEDIA_OF_TYPE[type];
  if (!kind || COMPRESSED.test(name) || OTHER_COMPRESSION.test(name)) return undefined;
  return kind;
}

/**
 * Which preview a file gets, from its type ('csv' for a.csv.gz) and name: a picture, sound, video or PDF the browser
 * shows; a Word file the page lays out as pages; delimited text, Parquet, JSON, JSON Lines or text the page reads;
 * anything else a download.
 */
export function previewKind(type: string, name: string): PreviewKind {
  if (OTHER_COMPRESSION.test(name)) return "report";
  const media = mediaKind(type, name);
  if (media) return media;
  if (WORD_TYPES.has(type)) return COMPRESSED.test(name) ? "report" : "word";
  if (type in SEPARATORS) return "table";
  if (type === "parquet" || type === "pq") return "parquet";
  if (type === "json" || type === "ipynb") return "json";
  if (type === "jsonl" || type === "ndjson") return "jsonl";
  if (TEXT_TYPES.has(type)) return "text";
  if (!type && NAMES_OF_TEXT.has(name.toLowerCase().replace(/\.gz$/, ""))) return "text";
  return "report";
}

/** Whether the browser shows the file itself from its address (a picture, sound, video, PDF). */
export function isShownByBrowser(kind: PreviewKind): boolean {
  return SHOWN.has(kind);
}

/**
 * Where a link in a Word file may go: http(s) and mailto as written, a '#bookmark' inside the document, and nothing
 * else ('' for javascript:, file: or a relative path), since the file is someone else's text.
 */
export function safeLink(href: string): string {
  const link = href.trim();
  if (link.startsWith("#")) return link;
  return SAFE_LINK.test(link) ? link : "";
}

/** What a Word preview says above its pages: '3 pages. The whole file, 48 KB.' */
export function wordWords(pages: number, size: string): string {
  const counted = pages === 1 ? "1 page" : `${pages.toLocaleString("en-US")} pages`;
  return size ? `${counted}. The whole file, ${size}.` : `${counted}. The whole file.`;
}

/** The separator a delimited type uses: ',' for csv, a tab for tsv, '|' for psv. */
export function separatorOf(type: string): string {
  return SEPARATORS[type] ?? ",";
}

function splitRecord(text: string, at: number, separator: string): [string[], number] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  let i = at;
  while (i < text.length) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (char === '"') quoted = false;
      else field += char;
      i += 1;
      continue;
    }
    if (char === '"' && field === "") quoted = true;
    else if (char === separator) {
      fields.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      const next = char === "\r" && text[i + 1] === "\n" ? i + 2 : i + 1;
      fields.push(field);
      return [fields, next];
    } else field += char;
    i += 1;
  }
  fields.push(field);
  return [fields, text.length];
}

/**
 * The first `most` records of delimited text (quoted fields, doubled quotes and line breaks inside quotes as RFC 4180
 * has them), the first record as the header. A record cut off at the end of what was read (`isCut`) is left out.
 */
export function parseDelimited(text: string, separator: string, most: number, isCut = false): Rows {
  const records: string[][] = [];
  let at = 0;
  while (at < text.length && records.length <= most) {
    const [fields, next] = splitRecord(text, at, separator);
    const isLastAndCut = isCut && next >= text.length;
    if (!isLastAndCut && !(fields.length === 1 && fields[0] === "")) records.push(fields);
    at = next;
  }
  const [header = [], ...rows] = records;
  return { columns: header, rows: rows.slice(0, most) };
}

/** The values of JSON Lines text, each line one, the first `most`; a line that isn't JSON is kept as its text. */
export function parseJsonLines(text: string, most: number, isCut = false): unknown[] {
  const lines = text.split(/\r?\n/);
  if (isCut) lines.pop();
  const values: unknown[] = [];
  for (const line of lines) {
    if (values.length >= most) break;
    if (!line.trim()) continue;
    try {
      values.push(JSON.parse(line));
    } catch {
      values.push(line);
    }
  }
  return values;
}

/**
 * Whether text that isn't one JSON value is JSON Lines instead (an object on each of its first lines), as many
 * '.json' files in data lakes are.
 */
export function isJsonLines(text: string, isCut = false): boolean {
  const values = parseJsonLines(text, JSON_LINES_CHECKED, isCut);
  return values.length > 0 && values.every((value) => isObject(value));
}

/** JSON Lines' values as rows: a column per key the values have, in the order first seen. */
export function rowsOfObjects(values: unknown[]): Rows {
  const columns: string[] = [];
  for (const value of values) {
    if (!isObject(value)) continue;
    for (const key of Object.keys(value)) if (!columns.includes(key)) columns.push(key);
  }
  if (!columns.length) return { columns: ["value"], rows: values.map((value) => [cellText(value)]) };
  const rows = values.map((value) => columns.map((column) => (isObject(value) ? cellText(value[column]) : "")));
  return { columns, rows };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A value as a table cell shows it: text as is, nothing as '', numbers, dates and nested values readably. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "bigint" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().replace(".000Z", "Z");
  if (value instanceof Uint8Array) return `${value.length} bytes`;
  try {
    return JSON.stringify(value, (_, inner) => (typeof inner === "bigint" ? String(inner) : inner));
  } catch {
    return String(value);
  }
}

/** What a '.json' file's text reads as: one JSON value, JSON Lines, or neither (text). */
export type JsonReading = { kind: "value"; value: unknown } | { kind: "lines" } | { kind: "text" };

/**
 * How a '.json' file's text reads. One JSON value comes first, so an object written on a single line is that object,
 * not JSON Lines of one row; text cut short can't be one value, so it's JSON Lines when its lines are objects.
 */
export function jsonReading(text: string, isCut = false): JsonReading {
  if (!isCut) {
    try {
      return { kind: "value", value: JSON.parse(text) };
    } catch {
      if (isJsonLines(text)) return { kind: "lines" };
      return { kind: "text" };
    }
  }
  return isJsonLines(text, true) ? { kind: "lines" } : { kind: "text" };
}

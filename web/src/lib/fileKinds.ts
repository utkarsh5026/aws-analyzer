/**
 * What kind of file a type is, so the S3 browser can draw each with an icon and a colour that say it at a glance:
 * 'parquet' and 'csv' are tables, 'pt' and 'safetensors' models, 'tar' and 'zip' archives. The groups follow the
 * reports' own icons (_kit/render.py's _ICONS), with code, text and logs added. Pure, so Vitest checks it.
 */

import type { BrowsedEntry } from "../api/types";

export type FileKind =
  | "bucket"
  | "folder"
  | "table"
  | "sheet"
  | "data"
  | "image"
  | "audio"
  | "video"
  | "archive"
  | "model"
  | "array"
  | "pdf"
  | "document"
  | "slides"
  | "notebook"
  | "code"
  | "log"
  | "text"
  | "file";

const KIND_OF_TYPE: Record<string, FileKind> = {};

function group(kind: FileKind, types: string[]) {
  for (const type of types) KIND_OF_TYPE[type] = kind;
}

group("table", ["csv", "tsv", "tab", "psv", "parquet", "pq", "orc", "feather", "arrow", "ipc", "avro", "delta"]);
group("sheet", ["xlsx", "xlsm", "xls", "ods"]);
group("data", ["json", "jsonl", "ndjson", "yaml", "toml", "xml", "ini", "cfg", "conf", "env", "properties"]);
group("image", ["png", "jpg", "gif", "webp", "bmp", "tiff", "svg", "ico", "heic"]);
group("audio", ["wav", "mp3", "flac", "ogg", "m4a", "aac"]);
group("video", ["mp4", "webm", "mov", "m4v", "avi", "mkv"]);
group("archive", ["zip", "tar", "tgz", "7z", "rar", "gz", "bz2", "xz", "zst", "snappy", "lz4"]);
group("model", ["safetensors", "pt", "pth", "ckpt", "onnx", "h5", "keras", "pkl", "pickle", "joblib", "gguf", "bin"]);
group("array", ["npy", "npz"]);
group("pdf", ["pdf"]);
group("document", ["docx", "docm", "doc", "dotx", "rtf", "odt"]);
group("slides", ["pptx", "pptm", "ppt", "ppsx", "odp"]);
group("notebook", ["ipynb"]);
group("code", ["py", "js", "ts", "sql", "sh", "r", "scala", "java", "go", "rs", "c", "cpp", "rb", "html", "css"]);
group("log", ["log", "out", "err"]);
group("text", ["txt", "md", "rst", "readme"]);

/** The kind a file type is ('parquet' -> table), 'file' for a type it doesn't know or none. */
export function kindOfType(type: string): FileKind {
  return KIND_OF_TYPE[type.toLowerCase()] ?? "file";
}

/** The kind an entry is drawn as: a bucket, a folder, or its file type's kind. */
export function kindOf(entry: Pick<BrowsedEntry, "kind" | "type">): FileKind {
  if (entry.kind === "bucket") return "bucket";
  if (entry.kind === "folder") return "folder";
  return kindOfType(entry.type);
}

const KIND_WORDS: Record<FileKind, string> = {
  bucket: "Bucket",
  folder: "Folder",
  table: "Table",
  sheet: "Spreadsheet",
  data: "Data or settings",
  image: "Picture",
  audio: "Sound",
  video: "Video",
  archive: "Archive",
  model: "Model",
  array: "NumPy array",
  pdf: "PDF",
  document: "Document",
  slides: "Slides",
  notebook: "Notebook",
  code: "Code",
  log: "Log",
  text: "Text",
  file: "File",
};

/** What a kind is, in a word or two, for the icon's tooltip and screen readers. */
export function kindWords(kind: FileKind): string {
  return KIND_WORDS[kind];
}

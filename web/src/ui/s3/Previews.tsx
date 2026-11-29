/**
 * A file previewed in the page itself, from its bytes (GET /api/s3/object), no report: the first rows of a CSV, TSV or
 * JSON Lines file (gzip undone by the browser), a Parquet file's first rows read a range at a time by hyparquet
 * (loaded when the first one opens), JSON as a tree, text and logs as they are, and pictures, sound, video and PDFs
 * shown by the browser from the file's address. What it reads is said under it ("the first 256 KB of 4.1 MB").
 * Anything it can't read says so, and the panel's "As in a notebook" shows the notebook's preview instead.
 */

import { useEffect, useState } from "preact/hooks";
import { firstText, objectAddress, rangedFile, sizeOf } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { JsonTree } from "../../blocks/JsonTree";
import {
  cellText,
  isGzipped,
  isJsonLines,
  type PreviewKind,
  parseDelimited,
  parseJsonLines,
  previewKind,
  type Rows,
  rowsOfObjects,
  separatorOf,
} from "../../lib/preview";
import { humanSize } from "../../lib/progress";

const READ_BYTES = 256 * 1024;
const MOST_ROWS = 200;
const PARQUET_ROWS = 100;
const PARQUET_MOST_GROUP_BYTES = 48 * 1024 * 1024;

type Shown =
  | { kind: "rows"; rows: Rows; said: string }
  | { kind: "json"; value: unknown; said: string }
  | { kind: "text"; text: string; said: string };

type Reading = { state: "reading" } | { state: "read"; shown: Shown } | { state: "failed"; message: string };

const kept = new Map<string, Shown>();

function compressedWords(isCut: boolean, size: string): string {
  const compressed = size ? ` (${size} compressed)` : "";
  if (!isCut) return `The whole file${compressed}.`;
  return `The first ${humanSize(READ_BYTES)} once uncompressed${compressed}; a preview reads no more.`;
}

function readWords(isCut: boolean, entry: BrowsedEntry): string {
  const size = entry.size === null ? "" : humanSize(entry.size);
  if (isGzipped(entry.name)) return compressedWords(isCut, size);
  if (!isCut) return size ? `The whole file, ${size}.` : "The whole file.";
  return `The first ${humanSize(READ_BYTES)}${size ? ` of ${size}` : ""}; a preview reads no more.`;
}

async function readTable(entry: BrowsedEntry): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, READ_BYTES, isGzipped(entry.name));
  const rows = parseDelimited(text, separatorOf(entry.type), MOST_ROWS, isCut);
  return {
    kind: "rows",
    rows,
    said: `${rows.rows.length.toLocaleString("en-US")} rows. ${readWords(isCut, entry)}`,
  };
}

function jsonLinesShown(text: string, isCut: boolean, entry: BrowsedEntry): Shown {
  const rows = rowsOfObjects(parseJsonLines(text, MOST_ROWS, isCut));
  return { kind: "rows", rows, said: `${rows.rows.length.toLocaleString("en-US")} lines. ${readWords(isCut, entry)}` };
}

async function readJsonLines(entry: BrowsedEntry): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, READ_BYTES, isGzipped(entry.name));
  return jsonLinesShown(text, isCut, entry);
}

async function readJson(entry: BrowsedEntry): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, READ_BYTES, isGzipped(entry.name));
  if (isJsonLines(text, isCut)) return jsonLinesShown(text, isCut, entry);
  if (isCut) return { kind: "text", text, said: `Too long to fold as JSON here. ${readWords(isCut, entry)}` };
  try {
    return { kind: "json", value: JSON.parse(text), said: readWords(false, entry) };
  } catch {
    return { kind: "text", text, said: "It isn't valid JSON, so here it is as text." };
  }
}

async function readText(entry: BrowsedEntry): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, READ_BYTES, isGzipped(entry.name));
  return { kind: "text", text, said: readWords(isCut, entry) };
}

function groupBytes(metadata: { row_groups: { columns: { meta_data?: { total_compressed_size: bigint } }[] }[] }) {
  const first = metadata.row_groups[0];
  if (!first) return 0;
  return first.columns.reduce((total, column) => total + Number(column.meta_data?.total_compressed_size ?? 0n), 0);
}

async function readParquet(entry: BrowsedEntry): Promise<Shown> {
  const { cachedAsyncBuffer, parquetMetadataAsync, parquetReadObjects } = await import("hyparquet");
  const size = entry.size ?? (await sizeOf(entry.uri));
  const file = cachedAsyncBuffer(rangedFile(entry.uri, size));
  const metadata = await parquetMetadataAsync(file);
  if (groupBytes(metadata) > PARQUET_MOST_GROUP_BYTES) {
    throw new Error("Its first row group is too big to read for a preview here: see it as in a notebook.");
  }
  const rows = await parquetReadObjects({ file, metadata, rowEnd: PARQUET_ROWS });
  const columns = metadata.schema.slice(1).map((field) => field.name);
  const total = Number(metadata.num_rows);
  const said = `The first ${rows.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows, ${columns.length} columns, ${metadata.row_groups.length} row groups (only the parts of the file they need were read).`;
  return {
    kind: "rows",
    rows: { columns, rows: rows.map((row) => columns.map((column) => cellText(row[column]))) },
    said,
  };
}

const READERS: Partial<Record<PreviewKind, (entry: BrowsedEntry) => Promise<Shown>>> = {
  table: readTable,
  jsonl: readJsonLines,
  json: readJson,
  text: readText,
  parquet: readParquet,
};

/** Whether the page previews this file itself. */
export function hasPagePreview(entry: BrowsedEntry): boolean {
  return previewKind(entry.type, entry.name) !== "report";
}

function useShown(entry: BrowsedEntry, kind: PreviewKind, again: number): Reading {
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  useEffect(() => {
    const read = READERS[kind];
    if (!read) return;
    let isCurrent = true;
    const known = kept.get(entry.uri);
    if (known && !again) {
      setReading({ state: "read", shown: known });
      return;
    }
    setReading({ state: "reading" });
    read(entry)
      .then((shown) => {
        kept.set(entry.uri, shown);
        if (isCurrent) setReading({ state: "read", shown });
      })
      .catch((error) => isCurrent && setReading({ state: "failed", message: String(error?.message ?? error) }));
    return () => {
      isCurrent = false;
    };
  }, [entry.uri, kind, again]);
  return reading;
}

function RowsTable({ rows }: { rows: Rows }) {
  return (
    <div class="aa-pv-table">
      <table>
        <thead>
          <tr>
            <th>#</th>
            {rows.columns.map((column, index) => (
              <th key={`${index}-${column}`}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.rows.map((row, index) => (
            <tr key={index}>
              <td class="aa-pv-index">{index}</td>
              {row.map((cell, column) => (
                <td key={column} title={cell.length > 40 ? cell : undefined}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ShownPart({ shown }: { shown: Shown }) {
  if (shown.kind === "rows") return <RowsTable rows={shown.rows} />;
  if (shown.kind === "json") return <JsonTree value={shown.value} />;
  return <pre class="aa-pv-text">{shown.text}</pre>;
}

function ReadPreview({ entry, kind, again }: { entry: BrowsedEntry; kind: PreviewKind; again: number }) {
  const reading = useShown(entry, kind, again);
  if (reading.state === "reading") {
    return (
      <p class="aa-s3-reading" role="status">
        <span class="aa-spin" aria-hidden="true" />
        {`Reading ${entry.name}…`}
      </p>
    );
  }
  if (reading.state === "failed") {
    return <p class="aa-status aa-bad">{`Couldn't preview ${entry.name} here: ${reading.message}`}</p>;
  }
  return (
    <div class="aa-pv">
      <p class="aa-pv-said">{reading.shown.said}</p>
      <ShownPart shown={reading.shown} />
    </div>
  );
}

function BrowserShown({ entry, kind }: { entry: BrowsedEntry; kind: PreviewKind }) {
  const address = objectAddress(entry.uri);
  if (kind === "image") return <img class="aa-pv-image" src={address} alt={entry.name} />;
  // biome-ignore lint/a11y/useMediaCaption: a file in S3 comes with no captions to offer
  if (kind === "audio") return <audio class="aa-pv-media" src={address} controls preload="metadata" />;
  // biome-ignore lint/a11y/useMediaCaption: a file in S3 comes with no captions to offer
  if (kind === "video") return <video class="aa-pv-media" src={address} controls preload="metadata" />;
  return <iframe class="aa-pv-pdf" src={address} title={entry.name} />;
}

/** The file's preview drawn in the page (`again` reads it afresh). */
export function PagePreview({ entry, again }: { entry: BrowsedEntry; again: number }) {
  const kind = previewKind(entry.type, entry.name);
  if (READERS[kind]) return <ReadPreview entry={entry} kind={kind} again={again} />;
  return <BrowserShown entry={entry} kind={kind} />;
}

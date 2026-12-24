/**
 * A file previewed in the page itself, from its bytes (GET /api/s3/object), no report: the first rows of a CSV, TSV or
 * JSON Lines file (gzip undone by the browser), a Parquet file's first rows read a range at a time by hyparquet
 * (loaded when the first one opens), JSON as a tree, text and logs as they are, pictures, sound, video and PDFs
 * shown by the browser from the file's address, and a Word file laid out as pages (WordPreview.tsx). What it reads
 * is said above it ("the first 256 KB of 4.1 MB"), beside its tools: Copy (the whole file as text, read again whole when the preview read only its start), Full screen (the
 * preview over the page, Esc to leave), and for JSON a tree that unfolds or folds at once, or the text indented. Long
 * values wrap rather than scroll the page sideways. A file it can't read says so, with a download.
 */

import { Download, Maximize2, Minimize2 } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { firstText, objectAddress, rangedFile, sizeOf } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { copyText } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import {
  cellText,
  isGzipped,
  jsonReading,
  type PreviewKind,
  parseDelimited,
  parseJsonLines,
  previewKind,
  type Rows,
  rowsOfObjects,
  separatorOf,
} from "../../lib/preview";
import { humanSize } from "../../lib/progress";
import { JsonText } from "../Coloured";
import { Icon } from "../Icon";
import { GHOST, QUIET, S3_READING, SEG, SPIN, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useEscape } from "../useEscape";
import { WordPages } from "./WordPreview";

const PV_TABLE = [
  "aa-pv-table tw:[.aa-pv-full_&]:max-h-none tw:[.aa-pv-full_&_td]:max-w-[520px] tw:max-h-[var(--aa-pv-tall,62vh)]",
  "tw:overflow-auto tw:border tw:border-line tw:rounded-[9px] tw:bg-surface",
  "tw:[&_table]:[border-collapse:collapse] tw:[&_table]:[font:.78rem/1.45_var(--mono)]",
  "tw:[&_table]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_th]:sticky tw:[&_th]:top-0",
  "tw:[&_th]:z-1 tw:[&_th]:py-1.5 tw:[&_th]:px-2.5 tw:[&_th]:border-b tw:[&_th]:border-b-line-2",
  "tw:[&_th]:bg-paper-2 tw:[&_th]:text-ink tw:[&_th]:font-semibold tw:[&_th]:text-left",
  "tw:[&_th]:whitespace-nowrap tw:[&_td]:min-w-[6ch] tw:[&_td]:max-w-[320px] tw:[&_td]:py-1",
  "tw:[&_td]:px-2.5 tw:[&_td]:border-b tw:[&_td]:border-b-line tw:[&_td]:whitespace-pre-wrap",
  "tw:[&_td]:[overflow-wrap:anywhere] tw:[&_td]:[vertical-align:top] tw:[&_tr:hover_td]:bg-paper",
  "tw:[&_th:first-child]:text-muted tw:[&_th:first-child]:text-right",
].join(" ");
const PV_TEXT = [
  "aa-pv-text tw:[.aa-pv-full_&]:max-h-none tw:max-h-[var(--aa-pv-tall,62vh)] tw:m-0 tw:py-2.5 tw:px-3 tw:overflow-auto",
  "tw:border tw:border-line tw:rounded-[9px] tw:bg-surface tw:text-ink tw:[font:.78rem/1.5_var(--mono)]",
  "tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:[font-feature-settings:'calt'_0,'liga'_0]",
].join(" ");
const PV = "aa-pv tw:flex tw:flex-col tw:gap-2 tw:min-w-0";
const PV_FULL = [
  "aa-pv-full tw:fixed tw:inset-0 tw:z-60 tw:pt-4 tw:px-[max(16px,3vw)] tw:pb-5 tw:overflow-auto",
  "tw:bg-page tw:[&]:gap-3",
].join(" ");
const PV_NAME = "aa-pv-name tw:[flex:0_1_auto] tw:m-0 tw:[font:600_.95rem_var(--mono)] tw:[overflow-wrap:anywhere]";
const PV_IMAGE = [
  "aa-pv-image tw:[.aa-pv-full_&]:max-h-none tw:block tw:max-w-full tw:max-h-[var(--aa-pv-tall,62vh)] tw:my-0 tw:mx-auto",
  "tw:border tw:border-line tw:rounded-[9px]",
  "tw:[background:repeating-conic-gradient(var(--paper-2)_0_25%,var(--surface)_0_50%)_0_0_/_16px_16px]",
].join(" ");
const PV_MEDIA = [
  "aa-pv-media tw:[.aa-pv-full_&]:max-h-none tw:block tw:w-full tw:max-h-[var(--aa-pv-tall,62vh)] tw:rounded-[9px]",
  "tw:[background:#000] tw:[&:is(audio)]:[background:none]",
].join(" ");
const PV_PDF = [
  "aa-pv-pdf tw:[.aa-pv-full_&]:h-[calc(100vh_-_90px)] tw:block tw:w-full tw:h-[var(--aa-pv-tall,70vh)] tw:border",
  "tw:border-line tw:rounded-[9px] tw:bg-surface",
].join(" ");
const PV_NONE = [
  "aa-pv-none tw:flex tw:flex-col tw:items-start tw:gap-2 tw:py-3.5 tw:px-4 tw:border tw:border-line",
  "tw:rounded-[9px] tw:bg-surface tw:text-[.88rem] tw:[&_p]:m-0",
].join(" ");

const READ_BYTES = 256 * 1024;
const MOST_ROWS = 200;
const PARQUET_ROWS = 100;
const PARQUET_MOST_GROUP_BYTES = 48 * 1024 * 1024;
const COPY_MOST_BYTES = 8 * 1024 * 1024;
const COPIED_MS = 1600;
const ALL_LEVELS = 1000;
const FIRST_LEVELS = 2;

/** The text a preview was read from, for Copy: `isCut` when it's only the file's start. */
interface Source {
  text: string;
  isCut: boolean;
}

type Shown =
  | { kind: "rows"; rows: Rows; said: string; source?: Source | undefined }
  | { kind: "json"; value: unknown; said: string; source: Source }
  | { kind: "text"; text: string; said: string; source: Source };

type Reading = { state: "reading" } | { state: "read"; shown: Shown } | { state: "failed"; message: string };

const kept = new Map<string, Shown>();

/** What a preview opened for something inside the file needs (a passage of it): where to open, how far to read. */
export interface PreviewAim {
  /** The page a PDF opens at, from 1. */
  page?: number | null;
  /** The most bytes to read of a file read as text, when what's looked for may be past the usual start. */
  most?: number;
  /** Called each time the file's words are drawn afresh, Full screen included: never for what the browser shows. */
  onDrawn?: () => void;
}

function compressedWords(isCut: boolean, size: string, most: number): string {
  const compressed = size ? ` (${size} compressed)` : "";
  if (!isCut) return `The whole file${compressed}.`;
  return `The first ${humanSize(most)} once uncompressed${compressed}; a preview reads no more.`;
}

function readWords(isCut: boolean, entry: BrowsedEntry, most: number): string {
  const size = entry.size === null ? "" : humanSize(entry.size);
  if (isGzipped(entry.name)) return compressedWords(isCut, size, most);
  if (!isCut) return size ? `The whole file, ${size}.` : "The whole file.";
  return `The first ${humanSize(most)}${size ? ` of ${size}` : ""}; a preview reads no more.`;
}

async function readTable(entry: BrowsedEntry, most: number): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, most, isGzipped(entry.name));
  const rows = parseDelimited(text, separatorOf(entry.type), MOST_ROWS, isCut);
  return {
    kind: "rows",
    rows,
    said: `${rows.rows.length.toLocaleString("en-US")} rows. ${readWords(isCut, entry, most)}`,
    source: { text, isCut },
  };
}

function jsonLinesShown(text: string, isCut: boolean, entry: BrowsedEntry, most: number): Shown {
  const rows = rowsOfObjects(parseJsonLines(text, MOST_ROWS, isCut));
  const said = `${rows.rows.length.toLocaleString("en-US")} lines. ${readWords(isCut, entry, most)}`;
  return { kind: "rows", rows, said, source: { text, isCut } };
}

async function readJsonLines(entry: BrowsedEntry, most: number): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, most, isGzipped(entry.name));
  return jsonLinesShown(text, isCut, entry, most);
}

async function readJson(entry: BrowsedEntry, most: number): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, most, isGzipped(entry.name));
  const source = { text, isCut };
  const reading = jsonReading(text, isCut);
  if (reading.kind === "value")
    return { kind: "json", value: reading.value, said: readWords(false, entry, most), source };
  if (reading.kind === "lines") return jsonLinesShown(text, isCut, entry, most);
  if (isCut)
    return { kind: "text", text, said: `Too long to fold as JSON here. ${readWords(isCut, entry, most)}`, source };
  return { kind: "text", text, said: "It isn't valid JSON, so here it is as text.", source };
}

async function readText(entry: BrowsedEntry, most: number): Promise<Shown> {
  const { text, isCut } = await firstText(entry.uri, most, isGzipped(entry.name));
  return { kind: "text", text, said: readWords(isCut, entry, most), source: { text, isCut } };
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
    throw new Error("Its first row group is too big to read for a preview here: download it to open it.");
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

const READERS: Partial<Record<PreviewKind, (entry: BrowsedEntry, most: number) => Promise<Shown>>> = {
  table: readTable,
  jsonl: readJsonLines,
  json: readJson,
  text: readText,
  parquet: readParquet,
};

function useShown(entry: BrowsedEntry, kind: PreviewKind, again: number, most: number): Reading {
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  useEffect(() => {
    const read = READERS[kind];
    if (!read) return;
    let isCurrent = true;
    const place = `${most}|${entry.uri}`;
    const known = kept.get(place);
    if (known && !again) {
      setReading({ state: "read", shown: known });
      return;
    }
    setReading({ state: "reading" });
    read(entry, most)
      .then((shown) => {
        kept.set(place, shown);
        if (isCurrent) setReading({ state: "read", shown });
      })
      .catch((error) => isCurrent && setReading({ state: "failed", message: String(error?.message ?? error) }));
    return () => {
      isCurrent = false;
    };
  }, [entry.uri, kind, again, most]);
  return reading;
}

function RowsTable({ rows }: { rows: Rows }) {
  return (
    <div class={PV_TABLE}>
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
              <td class="aa-pv-index tw:[.aa-pv-table_&]:text-muted tw:[.aa-pv-table_&]:text-right">{index}</td>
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

/**
 * The whole file as text for Copy: what the preview read when that was all of it, else the file read again, up to
 * COPY_MOST_BYTES (a gzip file undone), or an Error saying it's too big to copy.
 */
async function wholeText(entry: BrowsedEntry, source: Source): Promise<string> {
  if (!source.isCut) return source.text;
  const whole = await firstText(entry.uri, COPY_MOST_BYTES, isGzipped(entry.name));
  if (whole.isCut) throw new Error(`It's over ${humanSize(COPY_MOST_BYTES)}: download it instead.`);
  return whole.text;
}

type CopyState = "idle" | "copying" | "copied" | "failed";

const COPY_WORDS: Record<CopyState, string> = {
  idle: "Copy",
  copying: "Copying…",
  copied: "Copied",
  failed: "Couldn't copy",
};

function CopyFile({ entry, source }: { entry: BrowsedEntry; source: Source }) {
  const [state, setState] = useState<CopyState>("idle");
  const [why, setWhy] = useState("");
  useEffect(() => {
    if (state !== "copied" && state !== "failed") return;
    const timer = setTimeout(() => setState("idle"), COPIED_MS * (state === "failed" ? 2 : 1));
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    setState("copying");
    try {
      const text = await wholeText(entry, source);
      const isCopied = await copyText(text);
      setWhy(isCopied ? "" : "The browser didn't allow it.");
      setState(isCopied ? "copied" : "failed");
    } catch (error) {
      setWhy(String((error as Error)?.message ?? error));
      setState("failed");
    }
  };
  return (
    <button
      type="button"
      class={GHOST}
      onClick={copy}
      disabled={state === "copying"}
      title={why || `Copy the whole of ${entry.name} as text`}
    >
      {COPY_WORDS[state]}
    </button>
  );
}

type JsonLook = "tree" | "text";

interface JsonViewProps {
  value: unknown;
  source: Source;
}

/** JSON as a tree to fold, or as indented text; Expand all and Collapse all unfold or fold every level at once. */
function JsonView({ value, source }: JsonViewProps) {
  const [look, setLook] = useState<JsonLook>("tree");
  const [levels, setLevels] = useState(FIRST_LEVELS);
  const [drawn, setDrawn] = useState(0);
  const unfold = (to: number) => {
    setLevels(to);
    setDrawn(drawn + 1);
  };
  return (
    <div class="aa-pv-json tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
      <div class="aa-pv-json-bar tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <fieldset class={SEG} aria-label="Show the JSON as">
          <button
            type="button"
            class={look === "tree" ? "aa-on" : ""}
            aria-pressed={look === "tree"}
            onClick={() => setLook("tree")}
          >
            Tree
          </button>
          <button
            type="button"
            class={look === "text" ? "aa-on" : ""}
            aria-pressed={look === "text"}
            onClick={() => setLook("text")}
          >
            Formatted
          </button>
        </fieldset>
        {look === "tree" ? (
          <>
            <button type="button" class={GHOST} onClick={() => unfold(ALL_LEVELS)}>
              Expand all
            </button>
            <button type="button" class={GHOST} onClick={() => unfold(0)}>
              Collapse all
            </button>
          </>
        ) : null}
      </div>
      {look === "tree" ? (
        <JsonTree key={drawn} value={value} openLevels={levels} />
      ) : (
        <pre class={PV_TEXT}>
          <JsonText text={source.isCut ? source.text : JSON.stringify(value, null, 2)} />
        </pre>
      )}
    </div>
  );
}

function ShownPart({ shown }: { shown: Shown }) {
  if (shown.kind === "rows") return <RowsTable rows={shown.rows} />;
  if (shown.kind === "json") return <JsonView value={shown.value} source={shown.source} />;
  return <pre class={PV_TEXT}>{shown.text}</pre>;
}

/** Drawn only while the preview fills the screen, so Esc leaves it then and does nothing otherwise. */
function LeavesOnEscape({ leave }: { leave: () => void }) {
  useEscape(leave);
  return null;
}

interface FrameProps {
  entry: BrowsedEntry;
  said?: string | undefined;
  source?: Source | undefined;
  onDrawn?: (() => void) | undefined;
  children: ComponentChildren;
}

/**
 * A preview with its tools above it: what was read, Copy, and Full screen, which lays the preview over the whole
 * page (its own scrolling, no height limit) until Esc or the button again.
 */
function PreviewFrame({ entry, said, source, onDrawn, children }: FrameProps) {
  const [isFull, setFull] = useState(false);
  useEffect(() => {
    if (said) onDrawn?.();
  }, [said, isFull]);
  return (
    <section class={isFull ? `${PV} ${PV_FULL}` : PV} aria-label={`Preview of ${entry.name}`}>
      <div class="aa-pv-bar tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        {isFull ? <p class={PV_NAME}>{entry.name}</p> : null}
        <p class="aa-pv-said tw:[flex:1_1_14em] tw:m-0 tw:text-muted tw:text-[.8rem]">{said ?? ""}</p>
        {source ? <CopyFile entry={entry} source={source} /> : null}
        <button
          type="button"
          class={GHOST}
          aria-pressed={isFull}
          onClick={() => setFull(!isFull)}
          title={isFull ? "Back to the panel (Esc)" : "Show it over the whole page"}
        >
          <Icon of={isFull ? Minimize2 : Maximize2} />
          {isFull ? "Close full screen" : "Full screen"}
        </button>
      </div>
      {isFull ? <LeavesOnEscape leave={() => setFull(false)} /> : null}
      {children}
    </section>
  );
}

interface PartProps {
  entry: BrowsedEntry;
  again: number;
  aim: PreviewAim;
}

function ReadPreview({ entry, kind, again, aim }: PartProps & { kind: PreviewKind }) {
  const reading = useShown(entry, kind, again, aim.most ?? READ_BYTES);
  if (reading.state === "reading") {
    return (
      <p class={S3_READING} role="status">
        <span class={SPIN} aria-hidden="true" />
        {`Reading ${entry.name}…`}
      </p>
    );
  }
  if (reading.state === "failed") {
    return <SmallTrouble class={STATUS}>{`Couldn't preview ${entry.name} here: ${reading.message}`}</SmallTrouble>;
  }
  const { shown } = reading;
  return (
    <PreviewFrame entry={entry} said={shown.said} source={shown.source} onDrawn={aim.onDrawn}>
      <ShownPart shown={shown} />
    </PreviewFrame>
  );
}

function BrowserShown({ entry, kind, page }: { entry: BrowsedEntry; kind: PreviewKind; page: number | null }) {
  const address = objectAddress(entry.uri);
  if (kind === "image") return <img class={PV_IMAGE} src={address} alt={entry.name} />;
  // biome-ignore lint/a11y/useMediaCaption: a file in S3 comes with no captions to offer
  if (kind === "audio") return <audio class={PV_MEDIA} src={address} controls preload="metadata" />;
  // biome-ignore lint/a11y/useMediaCaption: a file in S3 comes with no captions to offer
  if (kind === "video") return <video class={PV_MEDIA} src={address} controls preload="metadata" />;
  const atPage = page === null ? address : `${address}#page=${page}&navpanes=0&view=FitH`;
  return <iframe key={atPage} class={PV_PDF} src={atPage} title={entry.name} />;
}

function WordPreview({ entry, again, aim }: PartProps) {
  const [said, setSaid] = useState("");
  return (
    <PreviewFrame entry={entry} said={said} onDrawn={aim.onDrawn}>
      <WordPages entry={entry} again={again} said={setSaid} />
    </PreviewFrame>
  );
}

/** A file the page can't draw itself: what it is, and a download. */
export function NoPagePreview({ entry }: { entry: BrowsedEntry }) {
  const type = entry.type ? `a .${entry.type} file` : "this kind of file";
  return (
    <div class={PV_NONE}>
      <p>{`The page can't draw ${type} itself yet.`}</p>
      <p class={QUIET}>Download it to open it in the app it's made for; its Details say how it's stored.</p>
      <a class={GHOST} href={objectAddress(entry.uri, true)} download={entry.name}>
        <Icon of={Download} />
        Download {entry.name}
      </a>
    </div>
  );
}

/** The file's preview drawn in the page (`again` reads it afresh; `aim` opens it at something inside it). */
export function PagePreview({ entry, again, aim = {} }: { entry: BrowsedEntry; again: number; aim?: PreviewAim }) {
  const kind = previewKind(entry.type, entry.name);
  if (READERS[kind]) return <ReadPreview entry={entry} kind={kind} again={again} aim={aim} />;
  if (kind === "word") return <WordPreview entry={entry} again={again} aim={aim} />;
  if (kind === "report") return <NoPagePreview entry={entry} />;
  return (
    <PreviewFrame entry={entry}>
      <BrowserShown entry={entry} kind={kind} page={aim.page ?? null} />
    </PreviewFrame>
  );
}

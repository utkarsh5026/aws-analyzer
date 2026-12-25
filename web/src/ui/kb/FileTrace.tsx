/**
 * One file followed into the index (the Files tab with follow=1, GET .../kbs/<kb>/trace): the file in S3, the chunks
 * it was cut into, the numbers each becomes and the entry of the index that holds them, side by side. Picking a chunk
 * shows its own entry, each part of it in the colour of the field it's in. A file that didn't get all the way stops
 * where it stopped, and says why and what puts it right. Text from the file is drawn as text.
 */

import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { type TraceField, type TracePage, traceAddress } from "../../api/connections";
import type { KbFile } from "../../api/kb";
import { CopyButton } from "../../blocks/actions";
import type { Chunk } from "../../blocks/bedrockTypes";
import { changedAgo } from "../../lib/ago";
import { chunkOf, followFile } from "../../lib/connections";
import { FILES_TAB, isStillInS3, kbPage } from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { CodeText } from "../Coloured";
import { ThingPicture } from "../connections/parts";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, PILL, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { OpenInS3 } from "../OpenInS3";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const CUT_STAGE = 2;
const NUMBERS_STAGE = 3;
const INDEX_STAGE = 4;
const STAGES = [
  "aa-tr-stages tw:grid tw:grid-cols-[minmax(0,.82fr)_minmax(0,1.15fr)_minmax(0,.8fr)_minmax(0,1.35fr)]",
  "tw:border tw:border-line tw:rounded-[14px] tw:bg-surface tw:overflow-hidden",
].join(" ");
const STAGE = [
  "aa-tr-stage tw:min-w-0 tw:py-4 tw:px-4.5 tw:[&+&]:border-l tw:[&+&]:border-line",
  "tw:[&.aa-not-reached]:opacity-45",
].join(" ");
const PAIRS = [
  "tw:grid tw:gap-1.5 tw:m-0 tw:text-[.84rem] tw:[&_div]:flex tw:[&_div]:justify-between tw:[&_div]:gap-3",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const CHUNK = [
  "aa-tr-chunk tw:block tw:w-full tw:text-left tw:py-2 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[9px]",
  "tw:bg-paper tw:text-ink tw:font-sans tw:text-[.82rem] tw:cursor-pointer tw:hover:border-accent",
  "tw:aria-pressed:border-accent tw:aria-pressed:[box-shadow:inset_0_0_0_1px_var(--accent)]",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:2px]",
].join(" ");
const ENTRY = [
  "aa-tr-entry tw:m-0 tw:border tw:border-line-2 tw:rounded-[10px] tw:overflow-hidden tw:text-[.83rem]",
  "tw:[&_div]:py-2 tw:[&_div]:px-3 tw:[&_div+div]:border-t tw:[&_div+div]:border-line tw:[&_dd]:m-0",
  "tw:[&_dd]:[overflow-wrap:anywhere] tw:[&_code]:[font:600_.78rem_var(--mono)] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const FIELD_COLOURS: Record<string, string> = {
  text: "tw:text-accent",
  vector: "tw:text-ok",
  metadata: "tw:text-warn",
};
const STOP = [
  "aa-tr-stop tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:py-3 tw:px-4 tw:rounded-xl tw:border tw:border-line",
  "tw:bg-surface tw:text-[.92rem] tw:[&_p]:m-0 tw:[&_p]:flex-[1_1_360px] tw:[&_code]:[font:.76rem_var(--mono)]",
  "tw:[&_code]:[overflow-wrap:anywhere] tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");

interface StageProps {
  icon: string;
  title: string;
  note: string;
  isReached: boolean;
  step: number;
  children: ComponentChildren;
}

function Stage({ icon, title, note, isReached, step, children }: StageProps) {
  return (
    <section
      class={`${STAGE} ${isReached ? OV_ENTER : "aa-not-reached"}`}
      style={{ "--aa-step": String(step) }}
      aria-label={title}
    >
      <header class="tw:flex tw:items-center tw:gap-2.5 tw:mb-3">
        <ThingPicture icon={icon} />
        <div class="tw:min-w-0">
          <h3 class="tw:m-0 tw:text-[.93rem] tw:font-semibold">{title}</h3>
          <span class="tw:block tw:text-muted tw:text-[.78rem] tw:[overflow-wrap:anywhere]">{note}</span>
        </div>
      </header>
      {isReached ? children : <p class={`${QUIET} tw:m-0`}>It didn't get here.</p>}
    </section>
  );
}

function StoredStage({ page }: { page: TracePage }) {
  const { file, metadata } = page.page;
  const pairs: [string, string][] = [
    ["Folder", file.folder || "/"],
    ["Size", file.size === null ? "not in S3" : humanSize(file.size)],
    ["Changed", changedAgo(file.modified) || "—"],
    [page.trace.reached >= INDEX_STAGE ? "Indexed" : "Last tried", changedAgo(file.indexed) || "never"],
    ["Metadata file", metadata?.found ? "yes" : "none"],
  ];
  return (
    <Stage icon="s3" title="The file" note={file.name} isReached step={0}>
      <dl class={PAIRS}>
        {pairs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Stage>
  );
}

function wordsOf(chunk: Chunk): string {
  return [...chunk.repeated, ...chunk.rest].map((part) => part.text).join("");
}

function chunkNote(chunk: Chunk): string {
  const page = chunk.page === null ? "" : `page ${chunk.page}, `;
  return `${page}about ${chunk.tokens.toLocaleString()} tokens`;
}

interface PickProps {
  chunks: Chunk[];
  picked: number;
  onPick: (chunk: number) => void;
}

function CutStage({ page, chunks, picked, onPick }: PickProps & { page: TracePage }) {
  const count = `${chunks.length}${page.page.chunk_summary?.truncated ? "+" : ""}`;
  const title = chunks.length ? `Cut into ${count} ${chunks.length === 1 ? "chunk" : "chunks"}` : "Cut into chunks";
  return (
    <Stage icon="scissors" title={title} note={page.cut} isReached={page.trace.reached >= CUT_STAGE} step={1}>
      <div class="tw:flex tw:flex-col tw:gap-2 tw:max-h-[440px] tw:overflow-auto tw:p-0.5">
        {chunks.map((chunk, index) => (
          <button
            key={chunk.number}
            type="button"
            class={CHUNK}
            aria-pressed={index === picked}
            onClick={() => onPick(index)}
          >
            <span class="tw:[display:-webkit-box] tw:[-webkit-line-clamp:3] tw:[-webkit-box-orient:vertical] tw:overflow-hidden">
              {wordsOf(chunk)}
            </span>
            <span class="tw:block tw:mt-1 tw:text-muted tw:text-[.76rem]">{chunkNote(chunk)}</span>
          </button>
        ))}
        {chunks.length ? null : <p class={`${QUIET} tw:m-0`}>Its chunks couldn't be read here.</p>}
      </div>
    </Stage>
  );
}

function NumbersStage({ page, picked }: { page: TracePage; picked: number }) {
  const numbers = page.dims ? `${page.dims.toLocaleString()} numbers` : "a list of numbers";
  return (
    <Stage
      icon="cpu"
      title="Turned into numbers"
      note={page.model}
      isReached={page.trace.reached >= NUMBERS_STAGE}
      step={2}
    >
      <p class="tw:m-0 tw:text-[1.35rem] tw:font-semibold tw:text-ok tw:[font-variant-numeric:tabular-nums]">
        {page.dims?.toLocaleString() ?? "—"}
      </p>
      <p class="tw:mt-0.5 tw:mb-0 tw:text-[.84rem]">
        {`Chunk ${picked + 1} becomes ${numbers}. A question becomes numbers the same way, and the closest chunks win.`}
      </p>
      <p class={`${QUIET} tw:mt-2 tw:mb-0`}>Bedrock doesn't hand the numbers back, so they aren't shown.</p>
    </Stage>
  );
}

function metadataWords(page: TracePage, chunk: Chunk | undefined): string {
  const attributes = Object.entries(page.page.metadata?.attributes ?? {}).map(([key, value]) => {
    return `${key} = ${typeof value === "string" ? value : JSON.stringify(value)}`;
  });
  const where = chunk?.page === null || chunk === undefined ? [] : [`page ${chunk.page}`];
  return [page.page.file.uri, ...where, ...attributes].join(" · ");
}

function fieldValue(field: TraceField, page: TracePage, chunk: Chunk | undefined): { value: string; what: string } {
  switch (field.role) {
    case "text":
      return { value: chunk ? wordsOf(chunk) : "", what: "the words an answer is written from" };
    case "vector":
      return {
        value: page.dims ? `${page.dims.toLocaleString()} numbers from ${page.model}` : `Numbers from ${page.model}`,
        what: "what a search compares",
      };
    case "metadata":
      return { value: metadataWords(page, chunk), what: "where it's from, and what a filter can use" };
    case "attributes":
      return { value: metadataWords(page, chunk), what: "what a filter can use" };
    default:
      return { value: "written by Bedrock", what: "the entry's ID" };
  }
}

function IndexStage({ page, chunk }: { page: TracePage; chunk: Chunk | undefined }) {
  const icon = page.store.startsWith("OpenSearch") ? "opensearch" : "database";
  const where = [page.store, page.index].filter(Boolean).join(", ");
  return (
    <Stage icon={icon} title="Stored in the index" note={where} isReached={page.trace.reached >= INDEX_STAGE} step={3}>
      <dl class={ENTRY}>
        {page.fields.map((field) => {
          const { value, what } = fieldValue(field, page, chunk);
          return (
            <div key={field.role}>
              <dt class={FIELD_COLOURS[field.role] ?? ""}>
                {field.name ? <code>{field.name}</code> : <b class="tw:font-semibold">the vector itself</b>}
              </dt>
              <dd class="tw:[display:-webkit-box] tw:[-webkit-line-clamp:6] tw:[-webkit-box-orient:vertical] tw:overflow-hidden">
                {value}
              </dd>
              <dd class="tw:text-muted tw:text-[.76rem]">{what}</dd>
            </div>
          );
        })}
      </dl>
    </Stage>
  );
}

function StopLine({ page }: { page: TracePage }) {
  const { trace, sync_command: command } = page;
  if (!trace.headline && !trace.says) return null;
  return (
    <div class={`${STOP} aa-tone-${trace.tone || "plain"}`}>
      <p>
        <b class="tw:font-semibold">{trace.headline}</b>
        {` ${trace.says}`}
      </p>
      {command ? (
        <>
          <code>
            <CodeText text={command} />
          </code>
          <CopyButton text={command} label="Copy the sync command" />
        </>
      ) : null}
    </div>
  );
}

interface FileTraceProps {
  kb: string;
  file: KbFile;
  args: Record<string, string>;
  previous: KbFile | null;
  next: KbFile | null;
}

function Bar({ kb, file, previous, next }: Omit<FileTraceProps, "args">) {
  const step = (to: KbFile | null, drawing: typeof ChevronLeft, words: string) => (
    <button
      type="button"
      class={GHOST}
      disabled={!to}
      title={words}
      aria-label={words}
      onClick={() => {
        if (to) location.hash = followFile(kb, to.key);
      }}
    >
      <Icon of={drawing} alone />
    </button>
  );
  return (
    <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
      <a class={`${GHOST} tw:no-underline`} href={kbPage(kb, FILES_TAB, { file: file.key })}>
        <Icon of={ArrowLeft} />
        All files
      </a>
      <h2 class="tw:[&&]:m-0 tw:[&&]:text-[1.05rem] tw:[overflow-wrap:anywhere]">{file.name}</h2>
      <span class={`${PILL} aa-tone-${file.tone}`}>{file.state_label}</span>
      {isStillInS3(file) ? <OpenInS3 uri={file.uri} class={GHOST} /> : null}
      <span class="tw:ml-auto tw:flex tw:gap-1.5">
        {step(previous, ChevronLeft, "Previous file")}
        {step(next, ChevronRight, "Next file")}
      </span>
    </div>
  );
}

/** A file's way into the index, a stage beside the next. */
export function FileTrace({ kb, file, args, previous, next }: FileTraceProps) {
  const read = useRead<TracePage>(traceAddress(kb, file.uri));
  const page = read.data;
  const chunks = page?.page.chunks?.chunks ?? [];
  const picked = chunkOf(args, chunks.length);
  const pick = (chunk: number) => {
    location.hash = followFile(kb, file.key, chunk);
  };
  return (
    <section class="aa-tr tw:mt-4.5 tw:flex tw:flex-col tw:gap-3.5" aria-label={`${file.name} followed into the index`}>
      <Bar kb={kb} file={file} previous={previous} next={next} />
      {read.error ? <Trouble>{`Couldn't follow ${file.name}: ${read.error}`}</Trouble> : null}
      {!page && read.reading ? <Waiting service="bedrock_kb">Reading its chunks and its metadata file…</Waiting> : null}
      {page ? (
        <>
          <StopLine page={page} />
          <div class={STAGES}>
            <StoredStage page={page} />
            <CutStage page={page} chunks={chunks} picked={picked} onPick={pick} />
            <NumbersStage page={page} picked={picked} />
            <IndexStage page={page} chunk={chunks[picked]} />
          </div>
          {page.page.notes.map((note) => (
            <p key={note} class={`${QUIET} tw:m-0`}>
              {note}
            </p>
          ))}
        </>
      ) : null}
    </section>
  );
}

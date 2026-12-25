/**
 * What's in the files: a wall with a square per file coloured by what's wrong with it, the kinds of file and what they add
 * up to, the file picked with its facts, and for tables that don't line up, a grid of which files have which columns. It
 * reads part of each file, so it says how many first and waits for a click; the click is in the address (`run=1`).
 */

import { ArrowUpRight, FileSearch } from "lucide-preact";
import { useState } from "preact/hooks";
import type { FileState, Inside, InsideFile, KindTotal, LookPage, ShapedFolder } from "../../../api/s3looks";
import type { Service } from "../../../api/types";
import { bucketOf } from "../../../lib/bucketPages";
import { nameOfKey } from "../../../lib/copiesLook";
import { kindOfType } from "../../../lib/fileKinds";
import { browseRoute, parentUri } from "../../../lib/folder";
import { columnsOf, factRows, gapOf, STATE_WORDS, stateCounts, totalWords } from "../../../lib/insideLook";
import { pageForCall } from "../../../lib/pages";
import { humanSize } from "../../../lib/progress";
import { fileType } from "../../../lib/ranked";
import { analyticsRoute, INSIDE_LOOK } from "../../../lib/s3Analytics";
import { Icon } from "../../Icon";
import { B_NOTE, CHIP, GHOST, OV_ENTER, OV_PANEL, QUIET, RUN } from "../../look";
import { LiveNim } from "../../nim/LiveNim";
import { Fixes, VerdictPanel, whole } from "../../overview/Parts";
import { FileIcon } from "../FileIcon";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { COLUMN, GRID, Panel, TOOLS } from "./pieces";
import { useLook } from "./useLook";

const PLAIN = "tw:[&]:inline-flex tw:[&]:items-center tw:[&]:gap-1.5 tw:no-underline";
const NIM_SIZE = 84;
const MORE_FILES = 1000;
const MOST_NAMED = 3;

const COLOURS: Record<FileState, string> = {
  broken: "var(--bad)",
  misnamed: "var(--bad)",
  locked: "var(--warn)",
  scanned: "var(--ft-image)",
  drifted: "var(--ft-data)",
  ok: "color-mix(in srgb, var(--ok) 45%, var(--surface))",
  empty: "var(--line-2)",
  archived: "var(--ft-array)",
  unread: "var(--paper-2)",
};

const SQUARE = [
  "aa-an-square tw:block tw:p-0 tw:w-[22px] tw:h-[22px] tw:rounded-[5px] tw:border-0 tw:cursor-pointer",
  "tw:motion-safe:[transition:scale_.12s,opacity_.2s] tw:hover:scale-120 tw:hover:z-1 tw:relative",
  "tw:[&.aa-on]:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--ink)] tw:[&.aa-dim]:opacity-20",
].join(" ");
const KIND = [
  "aa-an-kind tw:flex tw:flex-col tw:gap-2 tw:py-3 tw:border-t tw:border-line tw:first:border-t-0 tw:first:pt-1",
  "tw:last:pb-0",
].join(" ");
const MATRIX = [
  "aa-an-matrix tw:border-collapse tw:text-[.82rem] tw:[&_th]:font-medium tw:[&_th]:align-bottom tw:[&_td]:py-0",
  "tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-line",
].join(" ");

function wallStyle(state: FileState) {
  return { background: COLOURS[state] };
}

interface WallProps {
  page: LookPage<Inside>;
  picked: InsideFile | null;
  only: FileState | null;
  onPick: (file: InsideFile) => void;
}

function KindRow({ kind, files, picked, only, onPick }: WallProps & { kind: KindTotal; files: InsideFile[] }) {
  return (
    <div class={KIND}>
      <span class="tw:flex tw:items-baseline tw:gap-2 tw:text-[.86rem]">
        <b>{kind.words}</b>
        <span class="tw:text-muted">
          {`${whole(kind.files)} ${kind.files === 1 ? "file" : "files"}, ${totalWords(kind)}`}
        </span>
        {kind.problems ? <span class="tw:text-warn">{`${whole(kind.problems)} with a problem`}</span> : null}
      </span>
      <div class="tw:flex tw:flex-wrap tw:gap-1">
        {files.map((file) => (
          <button
            key={file.key}
            type="button"
            class={`${SQUARE}${picked?.key === file.key ? " aa-on" : ""}${only && file.state !== only ? " aa-dim" : ""}`}
            style={wallStyle(file.state)}
            aria-pressed={picked?.key === file.key}
            aria-label={`${nameOfKey(file.key)}: ${STATE_WORDS[file.state].label}`}
            title={`${nameOfKey(file.key)}: ${file.summary}`}
            onClick={() => onPick(file)}
          />
        ))}
      </div>
    </div>
  );
}

function Wall(props: WallProps & { onOnly: (state: FileState | null) => void }) {
  const { files, kinds } = props.page.body;
  return (
    <Panel title="Every file, a square each" note="click one to see what's in it" step={1}>
      <div class={`${TOOLS} tw:mb-1.5`}>
        {stateCounts(files).map(({ state, files: count }) => (
          <button
            key={state}
            type="button"
            class={`${CHIP}${props.only === state ? " aa-on" : ""}`}
            aria-pressed={props.only === state}
            onClick={() => props.onOnly(props.only === state ? null : state)}
          >
            <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[3px]" style={wallStyle(state)} aria-hidden="true" />
            {`${STATE_WORDS[state].label} ${whole(count)}`}
          </button>
        ))}
      </div>
      {kinds.map((kind) => (
        <KindRow key={kind.kind} {...props} kind={kind} files={files.filter((file) => file.kind === kind.kind)} />
      ))}
    </Panel>
  );
}

function Picked({ file, uri }: { file: InsideFile | null; uri: string }) {
  if (!file) {
    return (
      <section class={OV_PANEL}>
        <p class={`${QUIET} tw:m-0`}>Pick a square to see what's in that file.</p>
      </section>
    );
  }
  const place = `s3://${bucketOf(uri)}/${file.key}`;
  const state = STATE_WORDS[file.state];
  const columns = columnsOf(file);
  return (
    <section class={`${OV_PANEL} aa-an-picked`} aria-label={nameOfKey(file.key)}>
      <p class="tw:flex tw:items-center tw:gap-2 tw:m-0 tw:min-w-0">
        <FileIcon kind={kindOfType(fileType(nameOfKey(file.key)))} size={20} />
        <b class="tw:font-mono tw:text-[.88rem] tw:[overflow-wrap:anywhere]">{nameOfKey(file.key)}</b>
      </p>
      <p class="tw:my-1.5 tw:text-[.88rem]">{file.summary}</p>
      <p class="tw:flex tw:items-baseline tw:gap-1.5 tw:m-0 tw:mb-2 tw:text-[.86rem]">
        <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[3px] tw:flex-none" style={wallStyle(file.state)} aria-hidden="true" />
        <span>
          <b>{state.label}</b>
          {state.means ? <span class="tw:text-muted">{`: ${state.means}`}</span> : null}
        </span>
      </p>
      {file.problem && !file.summary.includes(file.problem) ? (
        <p class={`${B_NOTE} aa-b-warn tw:text-[.84rem]`}>{file.problem}</p>
      ) : null}
      {file.notes.map((note) => (
        <p key={note} class={`${QUIET} tw:my-1`}>
          {note}
        </p>
      ))}
      <dl class="tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-1 tw:my-2 tw:text-[.84rem] tw:[&_dt]:text-muted tw:[&_dd]:m-0">
        <dt>Size</dt>
        <dd>{humanSize(file.size)}</dd>
        {factRows(file).map((fact) => [
          <dt key={fact.name}>{fact.name}</dt>,
          <dd key={`${fact.name}-is`}>{fact.text}</dd>,
        ])}
      </dl>
      {columns.length ? (
        <p class="tw:flex tw:flex-wrap tw:gap-1 tw:my-2">
          {columns.map((column) => (
            <code key={column} class="tw:text-[.76rem] tw:py-px tw:px-1.5 tw:rounded tw:bg-paper-2">
              {column}
            </code>
          ))}
        </p>
      ) : null}
      <a class={`${GHOST} ${PLAIN}`} href={browseRoute({ uri: parentUri(place), file: place })}>
        Open the file
        <Icon of={ArrowUpRight} />
      </a>
    </section>
  );
}

function shapeFiles(files: string[]): string {
  const named = files.slice(0, MOST_NAMED).map(nameOfKey).join(", ");
  return files.length > MOST_NAMED ? `${named} and ${files.length - MOST_NAMED} more` : named;
}

/** What sets a shape apart from its folder's usual one, in words. */
function shapeWords(folder: ShapedFolder, shape: ShapedFolder["shapes"][number]): string {
  if (shape.is_usual) return "the usual columns";
  const { missing, added } = gapOf(folder, shape);
  const lacks = missing.length ? `lacks ${missing.join(", ")}` : "";
  const adds = added.length ? `adds ${added.join(", ")}` : "";
  return [lacks, adds].filter(Boolean).join("; ") || "the same columns in another order";
}

/** Which files have which columns: a line per set of columns, a mark where it has one, the odd ones coloured. */
function Matrix({ folder }: { folder: ShapedFolder }) {
  const [usual] = folder.shapes;
  return (
    <Panel
      title={`Columns that don't line up in ${folder.folder || "the top level"}`}
      note={`${folder.shapes.length} different sets of columns`}
      step={3}
    >
      <div class="tw:overflow-x-auto">
        <table class={MATRIX}>
          <thead>
            <tr>
              <th class="tw:text-left tw:pr-4 tw:pb-1.5">Files</th>
              {folder.columns.map((column) => (
                <th key={column} class="tw:px-2.5 tw:pb-1.5 tw:font-mono tw:text-[.76rem]">
                  <span class={usual?.columns.includes(column) ? "" : "tw:text-warn"}>{column}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {folder.shapes.map((shape) => {
              return (
                <tr key={shape.files[0]}>
                  <td class="tw:pr-4 tw:min-w-[230px]" title={shape.files.join("\n")}>
                    <span class="tw:block tw:py-1.5 tw:leading-tight">
                      <b>{`${whole(shape.files.length)} ${shape.files.length === 1 ? "file" : "files"}`}</b>
                      <span
                        class={shape.is_usual ? "tw:text-muted" : "tw:text-warn"}
                      >{`, ${shapeWords(folder, shape)}`}</span>
                      <small class="tw:block tw:text-muted">{shapeFiles(shape.files)}</small>
                    </span>
                  </td>
                  {folder.columns.map((column) => {
                    const has = shape.columns.includes(column);
                    const isUsual = usual?.columns.includes(column) ?? false;
                    const colour = has ? (isUsual ? COLOURS.ok : COLOURS.drifted) : "transparent";
                    return (
                      <td key={column} class="tw:px-1">
                        <i
                          class={`tw:block tw:h-6 tw:min-w-10 tw:rounded ${!has && isUsual ? "tw:border tw:border-dashed tw:border-warn" : ""}`}
                          style={{ background: colour }}
                          title={`${column}: ${has ? "there" : "not there"}`}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {folder.more_columns ? <p class={QUIET}>{`and ${folder.more_columns} more columns`}</p> : null}
    </Panel>
  );
}

function InsideBody({ page, service }: { page: LookPage<Inside>; service: Service }) {
  const { body, uri } = page;
  const [only, setOnly] = useState<FileState | null>(null);
  const [first] = stateCounts(body.files);
  const [picked, setPicked] = useState<InsideFile | null>(
    () => body.files.find((file) => file.state === first?.state) ?? null,
  );
  const more = analyticsRoute(uri, INSIDE_LOOK, { run: "1", limit: String(MORE_FILES) });
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        findings={page.findings}
        links={
          body.is_whole || body.limit >= MORE_FILES
            ? []
            : [{ label: `Look into ${whole(MORE_FILES)}`, href: more, isPrimary: false }]
        }
      />
      {body.files.length ? (
        <div class={GRID}>
          <div class={COLUMN}>
            <Wall page={page} picked={picked} only={only} onPick={setPicked} onOnly={setOnly} />
            {body.shapes.map((folder) => (
              <Matrix key={`${folder.folder}${folder.kind}`} folder={folder} />
            ))}
            <Fixes
              findings={page.findings}
              passing={[]}
              empty="Nothing in these files would trip up a job that reads them."
              pageFor={(action) => pageForCall(service.key, action)}
              labelFor={() => "Open it"}
              offered={new Set(service.commands.map((command) => command.name))}
            />
          </div>
          <div class="tw:sticky tw:top-[calc(var(--bar)+56px)]">
            <Picked file={picked} uri={uri} />
          </div>
        </div>
      ) : null}
    </>
  );
}

function AskFirst({ uri }: { uri: string }) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER} aa-an-ask tw:flex tw:items-center tw:gap-6 tw:[&]:py-6 tw:[&]:px-7`}>
      <LiveNim mood="puzzled" size={NIM_SIZE} />
      <div>
        <h2 class="tw:m-0 tw:text-[1.08rem] tw:font-semibold">Would a job read these files without tripping?</h2>
        <p class="tw:mt-1 tw:mb-3 tw:max-w-[68ch] tw:text-muted tw:text-[.9rem]">
          It opens the part of each file that says what's in it, a PDF's page list or a table's header, never the whole
          file unless it's small. It finds scanned PDFs, files that aren't what their name says, locked ones and tables
          whose columns don't match. It reads 1 GB at most.
        </p>
        <div class="tw:flex tw:flex-wrap tw:gap-2.5">
          <a class={`${RUN} ${PLAIN}`} href={analyticsRoute(uri, INSIDE_LOOK, { run: "1" })}>
            <Icon of={FileSearch} />
            Look into the first 200 files
          </a>
          <a
            class={`${GHOST} ${PLAIN}`}
            href={analyticsRoute(uri, INSIDE_LOOK, { run: "1", limit: String(MORE_FILES) })}
          >
            {`The first ${whole(MORE_FILES)}`}
          </a>
        </div>
      </div>
    </section>
  );
}

function Looked({ service, uri, limit }: { service: Service; uri: string; limit: string }) {
  const read = useLook<Inside>("inside", uri, limit ? { limit } : {});
  return (
    <LookFrame
      read={read}
      doing={`Looking into the files below ${uri}`}
      reads={read.page ? `${humanSize(read.page.body.bytes_read)} of the files` : "part of each file"}
    >
      {(page) => <InsideBody page={page} service={service} />}
    </LookFrame>
  );
}

export function InsideLook({ service, uri, options }: LookProps) {
  if (!options.run) return <AskFirst uri={uri} />;
  return <Looked service={service} uri={uri} limit={options.limit ?? ""} />;
}

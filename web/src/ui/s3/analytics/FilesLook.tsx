/**
 * Every file below the folder placed by size and age: a grid of size bands by age bands, each cell with its bytes and how
 * many files make them, and totals along its edges. A cell opens its largest files under it; so do the picks the
 * reader comes with (the largest, the newest, the oldest, the big and old ones). Drawn from the space's listing.
 */

import { useState } from "preact/hooks";
import type { ListedFile } from "../../../api/s3looks";
import type { FieldCell, Landscape, SpacePage } from "../../../api/s3space";
import { changedAgo } from "../../../lib/ago";
import { nameOfKey } from "../../../lib/copiesLook";
import { kindOfType } from "../../../lib/fileKinds";
import {
  axisTotals,
  type Band,
  bandWords,
  cellAt,
  filesOfPick,
  isIn,
  PICKS,
  type Pick,
  pickOf,
} from "../../../lib/filesField";
import { browseRoute, parentUri } from "../../../lib/folder";
import { humanSize } from "../../../lib/progress";
import { classWords, fileType } from "../../../lib/ranked";
import { analyticsRoute, RULE_LOOK } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { washed } from "../../../lib/spaceMap";
import { CHIP, QUIET } from "../../look";
import { VerdictPanel, whole } from "../../overview/Parts";
import { FileIcon } from "../FileIcon";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { LISTED_ONLY, PartlyRead, STOP_LABEL } from "./PartlyRead";
import { Panel } from "./pieces";
import { useSpace } from "./useLook";

const PERCENT = 100;
const STRONGEST = 55;
const FAINTEST = 6;
const MOST_LISTED = 20;

const FIELD = [
  "aa-an-field tw:grid tw:grid-cols-[104px_repeat(7,minmax(0,1fr))_92px] tw:gap-[3px] tw:mt-2 tw:text-[.8rem]",
  "tw:[&_small]:block tw:[&_small]:text-[.72rem] tw:[&_small]:text-muted",
].join(" ");
const CELL = [
  "aa-an-cell tw:relative tw:h-[58px] tw:py-1.5 tw:px-2 tw:border-0 tw:rounded-md tw:text-left tw:text-ink tw:font-sans",
  "tw:text-[.84rem] tw:font-semibold tw:cursor-pointer tw:leading-[1.25] tw:[&_small]:font-normal",
  "tw:motion-safe:[transition:scale_.15s,box-shadow_.15s] tw:motion-safe:hover:scale-[1.03] tw:hover:z-1",
  "tw:[&.aa-on]:shadow-[inset_0_0_0_2px_var(--accent)] tw:[&.aa-dim]:opacity-45",
].join(" ");
const EMPTY = "tw:h-[58px] tw:rounded-md tw:border tw:border-dashed tw:border-line";
const SIDE = "tw:self-center tw:text-muted tw:[&_b]:text-ink tw:[&_b]:font-semibold";
const EDGE_BAR = "tw:block tw:rounded-[2px] tw:bg-accent tw:opacity-60";
const LIST = [
  "aa-an-list tw:w-full tw:border-collapse tw:text-[.84rem] tw:[&_th]:text-left tw:[&_th]:font-medium tw:[&_th]:text-muted",
  "tw:[&_th]:text-[.76rem] tw:[&_:is(td,th)]:py-1.5 tw:[&_:is(td,th)]:pr-3 tw:[&_tr+tr_td]:border-t",
  "tw:[&_td]:border-line tw:[&_.aa-num]:text-right tw:[&_.aa-num]:whitespace-nowrap",
].join(" ");
const NAME =
  "tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:no-underline tw:font-mono tw:text-[.8rem] tw:[&]:text-ink!";

function strengthOf(share: number): number {
  return FAINTEST + Math.sqrt(share) * (STRONGEST - FAINTEST);
}

interface FieldProps {
  field: Landscape;
  pick: Pick;
  onPick: (pick: Pick) => void;
}

function Cell({ cell, share, field, pick, onPick }: FieldProps & { cell: FieldCell; share: number }) {
  const band: Band = { size: cell.size_band, age: cell.age_band };
  const isOn = pick.kind === "cell" && isIn(pick, band);
  const isDim = !isOn && !isIn(pick, band);
  return (
    <button
      type="button"
      class={`${CELL}${isOn ? " aa-on" : ""}${isDim ? " aa-dim" : ""}`}
      style={{ background: washed("var(--accent)", strengthOf(share)) }}
      aria-pressed={isOn}
      title={`${bandWords(field, band)}: ${humanSize(cell.size)}, ${money(cell.cost_month)} a month`}
      onClick={() => onPick({ kind: "cell", ...band })}
    >
      {humanSize(cell.size)}
      <small>{`${whole(cell.files)} ${cell.files === 1 ? "file" : "files"}`}</small>
    </button>
  );
}

/** The largest sizes at the top and today on the left, so the big and old files gather in the top right corner. */
function Field(props: FieldProps) {
  const { field } = props;
  const largest = Math.max(1, ...field.cells.map((cell) => cell.size));
  const { bySize, byAge } = axisTotals(field);
  const most = Math.max(1, ...bySize, ...byAge);
  const rows = field.sizes
    .map((label, size) => ({ label, size }))
    .filter((row) => bySize[row.size])
    .reverse();
  return (
    <div class={FIELD}>
      {rows.map(({ label, size }) => [
        <span key={`${label}-name`} class={SIDE}>
          {label}
        </span>,
        ...field.ages.map((age, at) => {
          const cell = cellAt(field, size, at);
          return cell ? (
            <Cell key={`${label}-${age}`} {...props} cell={cell} share={cell.size / largest} />
          ) : (
            <span key={`${label}-${age}`} class={EMPTY} aria-hidden="true" />
          );
        }),
        <span key={`${label}-total`} class={`${SIDE} tw:pl-1.5`}>
          <i class={`${EDGE_BAR} tw:h-1.5 tw:mb-0.5`} style={{ width: `${((bySize[size] ?? 0) / most) * PERCENT}%` }} />
          {bySize[size] ? humanSize(bySize[size] ?? 0) : "none"}
        </span>,
      ])}
      <span />
      {field.ages.map((age, at) => (
        <span key={age} class="tw:text-muted tw:pt-1 tw:px-0.5">
          <i class={`${EDGE_BAR} tw:h-1.5 tw:mb-1`} style={{ width: `${((byAge[at] ?? 0) / most) * PERCENT}%` }} />
          {age}
        </span>
      ))}
      <span class="tw:pt-3 tw:pl-1.5 tw:text-muted tw:text-[.74rem]">last changed</span>
    </div>
  );
}

function FileRow({ file, bucket, largest, now }: { file: ListedFile; bucket: string; largest: number; now: number }) {
  const uri = `s3://${bucket}/${file.key}`;
  return (
    <tr>
      <td class="tw:max-w-0 tw:w-[46%]">
        <a class={NAME} href={browseRoute({ uri: parentUri(uri), file: uri })} title={uri}>
          <FileIcon kind={kindOfType(fileType(nameOfKey(file.key)))} />
          <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
            <span class="tw:text-muted">{file.key.slice(0, file.key.lastIndexOf("/") + 1)}</span>
            {nameOfKey(file.key)}
          </span>
        </a>
      </td>
      <td class="tw:w-[22%]" aria-hidden="true">
        <i class={`${EDGE_BAR} tw:h-1.5`} style={{ width: `${Math.max(1, (file.size / largest) * PERCENT)}%` }} />
      </td>
      <td class="aa-num">{humanSize(file.size)}</td>
      <td class="aa-num" title={file.modified}>
        {changedAgo(file.modified, now)}
      </td>
      <td class="tw:whitespace-nowrap tw:text-muted">{classWords(file.storage_class)}</td>
    </tr>
  );
}

function Listed({ space, pick }: { space: SpacePage; pick: Pick }) {
  const [isAll, setAll] = useState(false);
  const { files, title, note } = filesOfPick(space.landscape, pick);
  const shown = isAll ? files : files.slice(0, MOST_LISTED);
  const bucket = space.uri.slice("s3://".length).split("/")[0] ?? "";
  const largest = Math.max(1, ...files.map((file) => file.size));
  const now = Date.parse(space.read_at);
  return (
    <Panel title={title} note={note} step={3} name="aa-an-listed">
      {files.length ? (
        <table class={LIST}>
          <thead>
            <tr>
              <th>File</th>
              <th />
              <th class="aa-num">Size</th>
              <th class="aa-num">Changed</th>
              <th>Class</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((file) => (
              <FileRow key={file.key} file={file} bucket={bucket} largest={largest} now={now} />
            ))}
          </tbody>
        </table>
      ) : (
        <p class={QUIET}>No file here is that big and that old.</p>
      )}
      {shown.length < files.length ? (
        <button type="button" class={`${CHIP} tw:mt-2`} onClick={() => setAll(true)}>
          {`Show all ${files.length}`}
        </button>
      ) : null}
    </Panel>
  );
}

function FilesBody({ space, first }: { space: SpacePage; first: Pick }) {
  const [pick, setPick] = useState(first);
  const field = space.landscape;
  const rule = { label: "Try a rule on the old ones", href: analyticsRoute(space.uri, RULE_LOOK), isPrimary: false };
  return (
    <>
      <VerdictPanel verdict={field.field_verdict} links={space.cold.size ? [rule] : []} />
      {space.size ? (
        <>
          <Panel title="Every file by size and age" note="big and old gather in the top right" step={1}>
            <div class="tw:flex tw:flex-wrap tw:gap-2">
              {PICKS.map((each) => (
                <button
                  key={each.kind}
                  type="button"
                  class={`${CHIP}${pick.kind === each.kind ? " aa-on" : ""}`}
                  aria-pressed={pick.kind === each.kind}
                  onClick={() => setPick({ kind: each.kind, size: 0, age: 0 })}
                >
                  {each.label}
                </button>
              ))}
            </div>
            <Field field={field} pick={pick} onPick={setPick} />
          </Panel>
          <Listed key={JSON.stringify(pick)} space={space} pick={pick} />
        </>
      ) : null}
    </>
  );
}

export function FilesLook({ uri, options }: LookProps) {
  const read = useSpace(uri);
  return (
    <LookFrame read={read} doing={`Placing every file below ${uri}`} reads={LISTED_ONLY} stopLabel={STOP_LABEL}>
      {(space) => (
        <>
          <PartlyRead space={space} onAll={() => read.start({ limit: null })} />
          <FilesBody space={space} first={pickOf(options.ranking)} />
        </>
      )}
    </LookFrame>
  );
}

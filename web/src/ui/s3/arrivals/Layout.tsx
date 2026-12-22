/**
 * The files as the tree they'll make in S3, before anything is sent: each with a tick, its size and what will happen
 * to it. A file whose name is taken asks what to do (Keep both, Replace, Skip); one that's there already, or that
 * nobody needs in S3, is left out and says why.
 */

import { ChevronRight } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import type { ArrivalPlan } from "../../../api/s3arrivals";
import { changedAgo } from "../../../lib/ago";
import {
  bytesOf,
  type Choice,
  type Choices,
  type Kind,
  type Row,
  type RowState,
  type TreeFile,
  type TreeFolder,
  treeLines,
} from "../../../lib/arrivals";
import { kindOfType } from "../../../lib/fileKinds";
import { typeOfName } from "../../../lib/preview";
import { humanSize } from "../../../lib/progress";
import { Icon } from "../../Icon";
import { GHOST } from "../../look";
import { useMinuteClock } from "../../useClock";
import { FileIcon } from "../FileIcon";
import { Segments } from "./Segments";

const TREE = [
  "aa-ar-tree tw:py-1 tw:px-0 tw:border tw:border-line tw:rounded-[9px] tw:bg-surface tw:max-h-[340px]",
  "tw:overflow-auto",
].join(" ");
const LINE = [
  "aa-ar-line tw:flex tw:items-center tw:gap-2 tw:min-h-[31px] tw:pr-3 tw:text-[.83rem] tw:hover:bg-paper",
  "tw:[&_input]:flex-none tw:[&_input]:w-[15px] tw:[&_input]:h-[15px] tw:[&_input]:m-0 tw:[&_input]:accent-accent",
  "tw:[&.aa-taken]:bg-warn-soft tw:[&.aa-idle_.aa-ar-name]:text-muted",
  "tw:[&.aa-left_.aa-ar-name]:line-through",
].join(" ");
const NAME = [
  "aa-ar-name tw:flex-1 tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:font-mono",
  "tw:[font-feature-settings:'calt'_0,'liga'_0]",
].join(" ");
const TAG = [
  "aa-ar-tag tw:flex-none tw:py-px tw:px-2 tw:rounded-full tw:text-[.75rem] tw:font-semibold tw:whitespace-nowrap",
  "tw:text-muted tw:[&.aa-new]:text-ok tw:[&.aa-new]:[background:color-mix(in_srgb,var(--ok)_13%,var(--surface))]",
  "tw:[&.aa-taken]:text-warn tw:[&.aa-taken]:[background:color-mix(in_srgb,var(--warn)_14%,var(--surface))]",
  "tw:[&.aa-bad]:text-bad tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-there]:bg-paper-2",
].join(" ");
const SIZE = "aa-ar-size tw:flex-none tw:w-[66px] tw:text-right tw:text-muted tw:text-[.79rem] tw:whitespace-nowrap";
const TWIST = [
  "aa-ar-twist tw:flex-none tw:w-[15px] tw:h-[22px] tw:p-0 tw:border-0 tw:[background:none] tw:text-muted",
  "tw:cursor-pointer tw:[&_svg]:[transition:rotate_.15s] tw:motion-reduce:[&_svg]:[transition:none]",
  "tw:[&[aria-expanded=true]_svg]:[rotate:90deg]",
].join(" ");
const CLASH = [
  "aa-ar-clash tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:pr-3 tw:pb-2 tw:bg-warn-soft tw:text-muted",
  "tw:text-[.79rem] tw:[&_p]:m-0 tw:[&_p]:flex-1 tw:[&_p]:min-w-[150px] tw:[&_code]:font-mono",
].join(" ");
const FILTERS = "aa-ar-filters tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mb-2";
const FILTER = [
  "aa-ar-filter tw:py-[3px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-surface tw:text-[.8rem]",
  "tw:cursor-pointer tw:hover:border-accent tw:[&:is(html_*)[aria-pressed=true]]:border-accent",
  "tw:[&[aria-pressed=true]]:bg-accent-soft",
].join(" ");

const INDENT = 18;
const FIRST_INDENT = 10;
const CLASH_INDENT = 46;
const LINES_AT_FIRST = 300;
const OPEN_AT_FIRST = 200;
const STATE_WORDS: Record<RowState, string> = {
  new: "New",
  taken: "Name taken",
  same: "Already there",
  left: "Left out",
  bad: "Can't go",
};
const STATES: RowState[] = ["taken", "bad", "new", "same", "left"];
const CHOICES: { value: Choice; label: string }[] = [
  { value: "both", label: "Keep both" },
  { value: "replace", label: "Replace" },
  { value: "skip", label: "Skip" },
];

interface LayoutProps {
  plan: ArrivalPlan;
  rows: Row[];
  kind: Kind;
  choices: Choices;
  onChoices: (choices: Choices) => void;
}

function indentOf(depth: number): number {
  return FIRST_INDENT + depth * INDENT;
}

function withTicks(choices: Choices, rows: Row[], isTicked: boolean): Choices {
  const ticks = new Map(choices.ticks);
  for (const row of rows) if (row.state !== "bad") ticks.set(row.index, isTicked);
  return { ...choices, ticks };
}

function withChoice(choices: Choices, rows: Row[], choice: Choice): Choices {
  const taken = new Map(choices.taken);
  for (const row of rows) taken.set(row.index, choice);
  return { ...choices, taken };
}

/** Whether the clash is with a file in the bucket, which can be replaced, not with another one being sent. */
function isInBucket(row: Row): boolean {
  return row.file.there_size !== null;
}

function Clash({ row, indent, onPick }: { row: Row; indent: number; onPick: (choice: Choice) => void }) {
  const now = useMinuteClock();
  const { there_size: size, there_modified: modified } = row.file;
  const there = size === null ? row.why : `In S3 now: ${humanSize(size)}, changed ${changedAgo(modified, now)}.`;
  const newName = row.target.split("/").at(-1);
  return (
    <div class={CLASH} style={{ paddingLeft: `${indent + CLASH_INDENT}px` }}>
      <p>
        {there}
        {row.choice === "both" ? (
          <>
            {" Yours goes in as "}
            <code>{newName}</code>.
          </>
        ) : null}
      </p>
      <Segments
        label={`What to do with ${row.path}`}
        options={isInBucket(row) ? CHOICES : CHOICES.filter((each) => each.value !== "replace")}
        value={row.choice}
        onPick={onPick}
      />
    </div>
  );
}

function tagOf(row: Row): string {
  if (row.state === "taken" && row.replaces) return "Replaces it";
  if (row.state === "taken" && row.choice === "skip") return "Skipped";
  return STATE_WORDS[row.state];
}

const CLASS_OF_STATE: Record<RowState, string> = {
  new: "aa-new",
  taken: "aa-taken",
  same: "aa-there",
  left: "",
  bad: "aa-bad",
};

interface LineProps extends LayoutProps {
  line: TreeFile;
}

function FileLine({ line, choices, onChoices }: LineProps) {
  const { row } = line;
  const isTicked = row.state !== "left" && row.state !== "bad";
  const classes = [LINE, row.target ? "" : "aa-idle", row.state === "left" ? "aa-left" : ""];
  if (row.state === "taken") classes.push("aa-taken");
  return (
    <>
      <div class={classes.join(" ")} style={{ paddingLeft: `${indentOf(line.depth)}px` }}>
        <span class="tw:flex-none tw:w-[15px]" />
        <input
          type="checkbox"
          checked={isTicked}
          disabled={row.state === "bad"}
          aria-label={`Send ${row.path}`}
          onChange={(event) => onChoices(withTicks(choices, [row], event.currentTarget.checked))}
        />
        <FileIcon kind={kindOfType(typeOfName(line.name))} />
        <span class={NAME} title={row.path}>
          {line.name}
        </span>
        {row.why && row.state !== "taken" ? (
          <span class="aa-ar-why tw:text-muted tw:text-[.79rem] tw:[flex:0_1_auto] tw:min-w-0">{row.why}</span>
        ) : null}
        {row.state === "left" ? null : <span class={`${TAG} ${CLASS_OF_STATE[row.state]}`}>{tagOf(row)}</span>}
        <span class={SIZE}>{humanSize(row.size)}</span>
      </div>
      {row.state === "taken" ? (
        <Clash
          row={row}
          indent={indentOf(line.depth)}
          onPick={(choice) => onChoices(withChoice(choices, [row], choice))}
        />
      ) : null}
    </>
  );
}

interface FolderLineProps extends LayoutProps {
  line: TreeFolder;
  onToggle: () => void;
}

function FolderLine({ line, choices, onChoices, onToggle }: FolderLineProps) {
  const able = line.rows.filter((row) => row.state !== "bad");
  const ticked = able.filter((row) => row.state !== "left").length;
  return (
    <div class={LINE} style={{ paddingLeft: `${indentOf(line.depth)}px` }}>
      <button
        type="button"
        class={TWIST}
        aria-expanded={line.isOpen}
        aria-label={`${line.isOpen ? "Close" : "Open"} ${line.name}`}
        onClick={onToggle}
      >
        <Icon of={ChevronRight} alone />
      </button>
      <input
        type="checkbox"
        checked={able.length > 0 && ticked === able.length}
        indeterminate={ticked > 0 && ticked < able.length}
        disabled={!able.length}
        aria-label={`Send everything in ${line.path}`}
        onChange={(event) => onChoices(withTicks(choices, able, event.currentTarget.checked))}
      />
      <FileIcon kind="folder" />
      <span class={`${NAME} tw:font-semibold`}>{`${line.name}/`}</span>
      {line.exists || line.rows.some((row) => row.target) ? (
        <span class={`${TAG} ${line.exists ? "aa-there" : "aa-new"}`}>
          {line.exists ? "Folder exists" : "New folder"}
        </span>
      ) : null}
      <span class={SIZE}>{humanSize(bytesOf(line.rows))}</span>
    </div>
  );
}

/** Every folder shut to begin with when there are a lot of files, so the tree's shape shows first. */
function shutAtFirst(rows: Row[]): Set<string> {
  if (rows.length <= OPEN_AT_FIRST) return new Set();
  return new Set(rows.filter((row) => row.path.includes("/")).map((row) => `${row.path.split("/")[0]}/`));
}

function Filters({
  rows,
  shown,
  onShow,
}: {
  rows: Row[];
  shown: RowState | "";
  onShow: (state: RowState | "") => void;
}) {
  const counts = STATES.map((state) => ({ state, count: rows.filter((row) => row.state === state).length }));
  const some = counts.filter((each) => each.count);
  if (some.length < 2) return null;
  return (
    <div class={FILTERS}>
      {some.map(({ state, count }) => (
        <button
          key={state}
          type="button"
          class={FILTER}
          aria-pressed={shown === state}
          onClick={() => onShow(shown === state ? "" : state)}
        >
          {`${count.toLocaleString("en-US")} ${STATE_WORDS[state].toLowerCase()}`}
        </button>
      ))}
    </div>
  );
}

function AllClashes({ rows, choices, onChoices }: Pick<LayoutProps, "rows" | "choices" | "onChoices">) {
  const clashes = rows.filter((row) => row.state === "taken" && isInBucket(row));
  if (clashes.length < 2) return null;
  const [first] = clashes;
  const isAlike = clashes.every((row) => row.choice === first?.choice);
  return (
    <div class="aa-ar-all tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2 tw:text-[.83rem]">
      <span class="tw:flex-1 tw:min-w-[150px]">{`${clashes.length.toLocaleString("en-US")} names are taken. For all of them:`}</span>
      <Segments
        label="What to do with every name that's taken"
        options={CHOICES}
        value={isAlike ? (first?.choice ?? null) : null}
        onPick={(choice) => onChoices(withChoice(choices, clashes, choice))}
      />
    </div>
  );
}

export function Layout(props: LayoutProps) {
  const { plan, rows, choices, onChoices } = props;
  const [shut, setShut] = useState(() => shutAtFirst(rows));
  const [shown, setShown] = useState<RowState | "">("");
  const [most, setMost] = useState(LINES_AT_FIRST);
  const there = useMemo(() => new Set(plan.folders_there), [plan]);
  const filtered = shown && rows.some((row) => row.state === shown) ? rows.filter((row) => row.state === shown) : rows;
  const lines = treeLines(filtered, shut, there);
  const toggle = (path: string) => {
    const next = new Set(shut);
    if (!next.delete(path)) next.add(path);
    setShut(next);
  };
  return (
    <>
      <Filters rows={rows} shown={shown} onShow={setShown} />
      <AllClashes rows={rows} choices={choices} onChoices={onChoices} />
      <div class={TREE}>
        {lines
          .slice(0, most)
          .map((line) =>
            line.kind === "folder" ? (
              <FolderLine key={line.path} {...props} line={line} onToggle={() => toggle(line.path)} />
            ) : (
              <FileLine key={line.row.index} {...props} line={line} />
            ),
          )}
        {lines.length > most ? (
          <p class="tw:my-2 tw:mx-3">
            <button type="button" class={GHOST} onClick={() => setMost(most + LINES_AT_FIRST)}>
              {`Show more (${(lines.length - most).toLocaleString("en-US")} lines left)`}
            </button>
          </p>
        ) : null}
      </div>
    </>
  );
}

/**
 * The folder beside another one: every subfolder as a bar on both sides of a middle line, longest where most is, with
 * what's the same, what differs and what only one side has; the files that aren't the same with which copy is newer; and
 * what copying either way would send. With no other folder named, the ones worth comparing with are offered.
 */

import { ArrowLeftRight, ArrowRight, GitCompareArrows, Search } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Comparison, CopyWay, DifferenceKind, FileDifference, LookPage } from "../../../api/s3looks";
import type { FolderPage } from "../../../api/types";
import { changedAgo } from "../../../lib/ago";
import {
  besidesUri,
  type CompareBy,
  filesShown,
  offCount,
  type SideBars,
  type SidePart,
  sideBars,
  suggestions,
} from "../../../lib/compareLook";
import { nameOfKey } from "../../../lib/copiesLook";
import { kindOfType } from "../../../lib/fileKinds";
import { browseRoute, parentUri } from "../../../lib/folder";
import { humanSize } from "../../../lib/progress";
import { fileType } from "../../../lib/ranked";
import { analyticsRoute, COMPARE_LOOK } from "../../../lib/s3Analytics";
import { Icon } from "../../Icon";
import { CHIP, OV_PANEL, QUIET, RUN } from "../../look";
import { VerdictPanel, whole } from "../../overview/Parts";
import { useRead } from "../../useRead";
import { FileIcon } from "../FileIcon";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { Choices, Code, Panel, Swatch, TOOLS } from "./pieces";
import { useLook } from "./useLook";

const PERCENT = 100;
const MOST_FILES = 60;

const COLOURS: Record<SidePart["kind"], string> = {
  same: "color-mix(in srgb, var(--ok) 42%, var(--surface))",
  unsure: "color-mix(in srgb, var(--muted) 38%, var(--surface))",
  different: "var(--ft-image)",
  only: "var(--accent)",
};
const KIND_WORDS: Record<DifferenceKind, string> = {
  different: "Changed",
  only_a: "Only here",
  only_b: "Only there",
  unsure: "Can't tell",
};

const FORM = [
  "aa-an-form tw:flex tw:items-center tw:gap-2.5 tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:h-9",
  "tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:rounded-lg tw:[&_input]:bg-page",
  "tw:[&_input]:text-ink tw:[&_input]:font-mono tw:[&_input]:text-[.84rem]",
].join(" ");
const ENDPOINT = "tw:font-mono tw:text-[.84rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:min-w-0";
const SUGGESTED = [
  "aa-an-suggest tw:flex tw:flex-col tw:py-2 tw:px-3 tw:rounded-lg tw:border tw:border-line tw:bg-paper tw:no-underline",
  "tw:min-w-0 tw:text-[.84rem] tw:[&]:text-ink! tw:hover:border-accent tw:[&_b]:font-mono tw:[&_b]:font-medium",
  "tw:[&_b]:overflow-hidden tw:[&_b]:text-ellipsis tw:[&_b]:whitespace-nowrap tw:[&_small]:text-muted",
].join(" ");
const ROW = [
  "aa-an-side tw:grid tw:grid-cols-[minmax(0,1fr)_190px_minmax(0,1fr)] tw:gap-2 tw:items-center tw:w-full tw:py-1",
  "tw:px-0 tw:border-0 tw:bg-transparent tw:text-ink tw:font-sans tw:text-[.82rem] tw:rounded-md tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const TABLE = [
  "aa-an-diffs tw:w-full tw:border-collapse tw:text-[.84rem] tw:mt-2 tw:[&_th]:text-left tw:[&_th]:font-medium",
  "tw:[&_th]:text-[.76rem] tw:[&_th]:text-muted tw:[&_:is(td,th)]:py-1.5 tw:[&_:is(td,th)]:pr-3 tw:[&_td]:border-t",
  "tw:[&_td]:border-line",
].join(" ");
const WORD: Record<DifferenceKind, string> = {
  different: "tw:text-(--ft-image)",
  only_a: "tw:text-accent",
  only_b: "tw:text-accent",
  unsure: "tw:text-muted",
};

function OtherFolder({ uri, other }: { uri: string; other: string }) {
  const [text, setText] = useState(other);
  const wanted = text.trim();
  const compare = (event: Event) => {
    event.preventDefault();
    if (wanted) location.hash = analyticsRoute(uri, COMPARE_LOOK, { other: wanted });
  };
  return (
    <form class={`${FORM} ${OV_PANEL}`} onSubmit={compare}>
      <span class={ENDPOINT} title={uri}>
        {uri}
      </span>
      {other ? (
        <a
          class={`${CHIP} tw:no-underline tw:[&]:text-ink!`}
          href={analyticsRoute(other, COMPARE_LOOK, { other: uri })}
          aria-label="Swap the two folders"
          title="Swap them"
        >
          <Icon of={ArrowLeftRight} alone />
        </a>
      ) : (
        <span class="tw:text-muted">with</span>
      )}
      <input
        type="text"
        aria-label="The other folder"
        value={text}
        spellcheck={false}
        placeholder="s3://bucket/folder/"
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class={RUN} disabled={!wanted || wanted === other}>
        <Icon of={GitCompareArrows} />
        Compare
      </button>
    </form>
  );
}

function foldersOf(page: FolderPage | null, kind: string): string[] {
  return (page?.entries ?? []).filter((entry) => entry.kind === kind).map((entry) => entry.uri);
}

function Suggested({ uri }: { uri: string }) {
  const above = besidesUri(uri);
  const beside = useRead<FolderPage>(above ? `api/s3/folder?${new URLSearchParams({ uri: above })}` : null);
  const every = useRead<FolderPage>("api/s3/folder?uri=");
  const buckets = foldersOf(every.data, "bucket").map((bucket) => bucket.slice("s3://".length).replace("/", ""));
  const offered = suggestions(uri, foldersOf(beside.data, "folder"), buckets);
  return (
    <Panel title="What would you like to put beside it?" note="a backup, a copy, another environment" step={1}>
      <p class={`${QUIET} tw:mt-0`}>
        Files are matched by their path below each folder, then by size and checksum. It finds a copy that isn't
        complete and a backup that's behind, without reading a file.
      </p>
      <div class="tw:grid tw:grid-cols-[repeat(auto-fill,minmax(250px,1fr))] tw:gap-2">
        {offered.map((each) => (
          <a key={each.uri} class={SUGGESTED} href={analyticsRoute(uri, COMPARE_LOOK, { other: each.uri })}>
            <b title={each.uri}>{each.uri.slice("s3://".length)}</b>
            <small>{each.why}</small>
          </a>
        ))}
      </div>
    </Panel>
  );
}

function Bar({ parts, isLeft }: { parts: SidePart[]; isLeft: boolean }) {
  return (
    <span class={`tw:flex tw:h-4 tw:gap-px ${isLeft ? "tw:flex-row-reverse" : ""}`} aria-hidden="true">
      {parts.map((part) => (
        <i
          key={part.kind}
          class="tw:block tw:h-full tw:rounded-[2px] tw:min-w-[3px] tw:motion-safe:[transition:width_.4s]"
          style={{ width: `${part.share * PERCENT}%`, background: COLOURS[part.kind] }}
        />
      ))}
    </span>
  );
}

function SideRow({ row, isOn, onPick }: { row: SideBars; isOn: boolean; onPick: () => void }) {
  const { sides } = row;
  const off = offCount(sides);
  return (
    <button type="button" class={`${ROW}${isOn ? " aa-on" : ""}`} aria-pressed={isOn} onClick={onPick}>
      <Bar parts={row.a} isLeft />
      <span class="tw:flex tw:flex-col tw:items-center tw:leading-tight tw:min-w-0">
        <b class="tw:font-mono tw:font-medium tw:text-[.8rem] tw:max-w-full tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {sides.folder || "files right here"}
        </b>
        <small class={off ? "tw:text-warn" : "tw:text-muted"}>{off ? `${whole(off)} not the same` : "the same"}</small>
      </span>
      <Bar parts={row.b} isLeft={false} />
    </button>
  );
}

interface MirrorProps {
  page: LookPage<Comparison>;
  folder: string | null;
  onFolder: (folder: string | null) => void;
}

function Mirror({ page, folder, onFolder }: MirrorProps) {
  const [by, setBy] = useState<CompareBy>("count");
  const [isAll, setAll] = useState(false);
  const { body } = page;
  const rows = sideBars(body.folders, by);
  const off = rows.filter((row) => offCount(row.sides) > 0);
  const shown = isAll || !off.length ? rows : off;
  const alike = rows.length - off.length;
  const [a, b] = body.names;
  return (
    <Panel title="Subfolder by subfolder" note="click one to see its files" step={2}>
      <div class={`${TOOLS} tw:mb-2.5`}>
        <Choices
          label="Length by"
          choices={[
            { value: "count", label: "Files" },
            { value: "size", label: "Size" },
          ]}
          value={by}
          onPick={setBy}
        />
        <span class="tw:flex tw:gap-3.5 tw:ml-auto">
          <Swatch colour={COLOURS.same}>the same</Swatch>
          <Swatch colour={COLOURS.different}>changed</Swatch>
          <Swatch colour={COLOURS.only}>only on this side</Swatch>
          {body.unsure ? <Swatch colour={COLOURS.unsure}>can't tell</Swatch> : null}
        </span>
      </div>
      <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_190px_minmax(0,1fr)] tw:gap-2 tw:mb-1 tw:text-[.84rem] tw:font-semibold">
        <span class="tw:text-right tw:font-mono">{a}</span>
        <span />
        <span class="tw:font-mono">{b}</span>
      </div>
      {shown.map((row) => (
        <SideRow
          key={row.sides.folder}
          row={row}
          isOn={folder === row.sides.folder}
          onPick={() => onFolder(folder === row.sides.folder ? null : row.sides.folder)}
        />
      ))}
      {shown.length < rows.length ? (
        <button type="button" class={`${CHIP} tw:mt-2`} onClick={() => setAll(true)}>
          {`${whole(alike)} more ${alike === 1 ? "is" : "are"} the same: show ${alike === 1 ? "it" : "them"}`}
        </button>
      ) : null}
      {body.other_folders ? <p class={QUIET}>{`and ${whole(body.other_folders)} more subfolders`}</p> : null}
    </Panel>
  );
}

function SideCell(props: {
  size: number | null;
  modified: string | null;
  isNewer: boolean;
  href: string;
  now: number;
}) {
  if (props.size === null) return <td class="tw:text-muted">not there</td>;
  return (
    <td class="tw:whitespace-nowrap">
      <a class="tw:no-underline tw:[&]:text-ink! tw:hover:underline" href={props.href}>
        {humanSize(props.size)}
      </a>
      <span class="tw:text-muted">{`, ${changedAgo(props.modified, props.now)}`}</span>
      {props.isNewer ? <b class="tw:text-ok tw:font-medium tw:text-[.78rem]"> newer</b> : null}
    </td>
  );
}

function fileHref(uri: string, path: string): string {
  const file = `${uri}${path}`;
  return browseRoute({ uri: parentUri(file), file });
}

function DifferenceRow({ file, page, now }: { file: FileDifference; page: LookPage<Comparison>; now: number }) {
  return (
    <tr>
      <td class={`${WORD[file.kind]} tw:font-medium tw:whitespace-nowrap`}>{KIND_WORDS[file.kind]}</td>
      <td class="tw:max-w-0 tw:w-[44%]">
        <span class="tw:flex tw:items-center tw:gap-2 tw:font-mono tw:text-[.8rem]" title={file.path}>
          <FileIcon kind={kindOfType(fileType(nameOfKey(file.path)))} />
          <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{file.path}</span>
        </span>
      </td>
      <SideCell
        size={file.size_a}
        modified={file.modified_a}
        isNewer={file.newer === "a"}
        href={fileHref(page.uri, file.path)}
        now={now}
      />
      <SideCell
        size={file.size_b}
        modified={file.modified_b}
        isNewer={file.newer === "b"}
        href={fileHref(page.body.other, file.path)}
        now={now}
      />
    </tr>
  );
}

function Differences({ page, folder, onFolder }: MirrorProps) {
  const [kind, setKind] = useState<DifferenceKind | "">("");
  const [words, setWords] = useState("");
  const [isAll, setAll] = useState(false);
  const { body } = page;
  const files = filesShown(body.files, { kind, folder, words });
  const kinds = (Object.keys(KIND_WORDS) as DifferenceKind[]).filter((each) => body.files.some((f) => f.kind === each));
  const now = Date.parse(page.read_at);
  const [a, b] = body.names;
  if (!body.file_count) return null;
  return (
    <Panel title="Files that aren't the same" note={`${whole(files.length)} of ${whole(body.file_count)}`} step={3}>
      <div class={TOOLS}>
        {kinds.map((each) => (
          <button
            key={each}
            type="button"
            class={`${CHIP}${kind === each ? " aa-on" : ""}`}
            aria-pressed={kind === each}
            onClick={() => setKind(kind === each ? "" : each)}
          >
            {`${KIND_WORDS[each]} ${whole(body.files.filter((file) => file.kind === each).length)}`}
          </button>
        ))}
        {folder === null ? null : (
          <button type="button" class={`${CHIP} aa-on`} onClick={() => onFolder(null)}>
            {`in ${folder || "the top"}, show all`}
          </button>
        )}
        <label class="tw:flex tw:items-center tw:gap-1.5 tw:ml-auto">
          <Icon of={Search} />
          <input
            type="search"
            aria-label="Filter the files"
            placeholder="Filter by name"
            class="tw:h-7 tw:px-2 tw:border tw:border-line-2 tw:rounded-md tw:bg-page tw:text-ink"
            value={words}
            onInput={(event) => setWords(event.currentTarget.value)}
          />
        </label>
      </div>
      <table class={TABLE}>
        <thead>
          <tr>
            <th>How</th>
            <th>File</th>
            <th>{a}</th>
            <th>{b}</th>
          </tr>
        </thead>
        <tbody>
          {files.slice(0, isAll ? undefined : MOST_FILES).map((file) => (
            <DifferenceRow key={`${file.kind}${file.path}`} file={file} page={page} now={now} />
          ))}
        </tbody>
      </table>
      {!files.length ? <p class={QUIET}>No file matches.</p> : null}
      {!isAll && files.length > MOST_FILES ? (
        <button type="button" class={`${CHIP} tw:mt-2`} onClick={() => setAll(true)}>
          {`Show all ${files.length}`}
        </button>
      ) : null}
    </Panel>
  );
}

function Way({ way, from, to }: { way: CopyWay; from: string; to: string }) {
  if (!way.files) return null;
  return (
    <div class="aa-an-way tw:min-w-0">
      <p class="tw:m-0 tw:mb-1.5 tw:text-[.9rem]">
        <b class="tw:inline-flex tw:items-center tw:gap-1.5">
          {from} <Icon of={ArrowRight} size={13} /> {to}
        </b>
        {` sends ${whole(way.files)} ${way.files === 1 ? "file" : "files"}, ${humanSize(way.size)}`}
      </p>
      <Code text={way.command} />
      {way.writes_over_newer ? (
        <p class="tw:mt-1.5 tw:mb-0 tw:text-[.84rem] tw:text-warn">
          {`It writes over ${whole(way.writes_over_newer)} ${way.writes_over_newer === 1 ? "file that's" : "files that are"} newer in ${to}: sync goes by size first.`}
        </p>
      ) : null}
    </div>
  );
}

function Ways({ body }: { body: Comparison }) {
  const [a, b] = body.names;
  const [there, back] = body.ways;
  if (!there?.files && !back?.files) return null;
  return (
    <Panel title="Bring them in line" note="--dryrun lists what it would copy: take it off to copy" step={4}>
      <div class="tw:grid tw:grid-cols-[repeat(auto-fit,minmax(380px,1fr))] tw:gap-4.5">
        {there ? <Way way={there} from={a} to={b} /> : null}
        {back ? <Way way={back} from={b} to={a} /> : null}
      </div>
    </Panel>
  );
}

function CompareBody({ page }: { page: LookPage<Comparison> }) {
  const [folder, setFolder] = useState<string | null>(null);
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      {page.body.folders.length ? <Mirror page={page} folder={folder} onFolder={setFolder} /> : null}
      <Differences page={page} folder={folder} onFolder={setFolder} />
      <Ways body={page.body} />
    </>
  );
}

function Compared({ uri, other }: { uri: string; other: string }) {
  const read = useLook<Comparison>("compare", uri, { other });
  return (
    <LookFrame read={read} doing="Listing both folders" reads="names, sizes and checksums in both folders">
      {(page) => <CompareBody page={page} />}
    </LookFrame>
  );
}

export function CompareLook({ uri, options }: LookProps) {
  const other = options.other ?? "";
  return (
    <>
      <OtherFolder uri={uri} other={other} />
      {other ? <Compared uri={uri} other={other} /> : <Suggested uri={uri} />}
    </>
  );
}

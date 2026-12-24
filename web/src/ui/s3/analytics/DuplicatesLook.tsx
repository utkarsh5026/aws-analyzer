/**
 * Files stored more than once: which folders hold each other's copies, as ribbons from the folder that keeps a file to
 * the ones that repeat it, then every group as a list to tick, what's ticked added up as it changes, and the script that
 * deletes it. Names and checksums are enough for most; files they can't settle are read only when asked.
 */

import { Check, Download, FileSearch, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Copies, CopyGroup, FolderTie, LookPage } from "../../../api/s3looks";
import { changedAgo } from "../../../lib/ago";
import { bucketOf } from "../../../lib/bucketPages";
import {
  deleteScript,
  everyCopy,
  type FlowNode,
  flowOf,
  folderOfKey,
  type Kept,
  keptOf,
  mirrorOf,
  nameOfKey,
  tickedTotal,
  tiesAt,
} from "../../../lib/copiesLook";
import { kindOfType } from "../../../lib/fileKinds";
import { browseRoute, parentUri } from "../../../lib/folder";
import { humanSize } from "../../../lib/progress";
import { classWords, fileType } from "../../../lib/ranked";
import { analyticsRoute, COMPARE_LOOK, DUPLICATES_LOOK } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { Icon } from "../../Icon";
import { B_NOTE, CHIP, GHOST, OV_ENTER, RUN } from "../../look";
import { VerdictPanel, whole } from "../../overview/Parts";
import { useWidth } from "../../useWidth";
import { FileIcon } from "../FileIcon";
import { saveText } from "../saveText";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { Choices, Code, Panel, TOOLS } from "./pieces";
import { useLook } from "./useLook";

const FLOW_ROOM = 210;
const NODE_WIDTH = 250;
const FIRST_GROUPS = 10;
const KEEPS = "var(--ft-table)";
const SPARE = "var(--accent)";

const NODE = [
  "aa-an-folder tw:absolute tw:flex tw:flex-col tw:justify-center tw:py-0.5 tw:px-2.5 tw:rounded-md tw:text-[.8rem]",
  "tw:leading-tight tw:overflow-hidden tw:no-underline tw:[&]:text-ink! tw:[&_b]:font-mono tw:[&_b]:font-medium",
  "tw:[&_:is(b,small)]:overflow-hidden tw:[&_:is(b,small)]:text-ellipsis tw:[&_:is(b,small)]:whitespace-nowrap",
  "tw:[&_small]:text-muted tw:[&.aa-dim]:opacity-35 tw:motion-safe:[transition:opacity_.2s]",
].join(" ");
const GROUP = [
  "aa-an-group tw:border-t tw:border-line tw:py-2.5 tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:gap-x-4 tw:gap-y-1",
  "tw:text-[.84rem]",
].join(" ");
const FILE = [
  "aa-an-copy tw:col-span-2 tw:grid tw:grid-cols-[22px_minmax(0,1fr)_auto_auto] tw:gap-2.5 tw:items-center tw:py-0.5",
  "tw:pl-0.5 tw:rounded-md tw:hover:bg-paper",
].join(" ");
const PATH = [
  "tw:font-mono tw:text-[.8rem] tw:no-underline tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
  "tw:[&]:text-ink! tw:[&.aa-gone]:line-through tw:[&.aa-gone]:opacity-55",
].join(" ");
const TOTAL = [
  "aa-an-total tw:sticky tw:bottom-3 tw:z-3 tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:py-2.5 tw:px-4.5 tw:rounded-xl",
  "tw:border tw:border-accent tw:bg-surface tw:shadow-[0_6px_24px_rgba(43,38,34,.14)] tw:text-[.9rem]",
  "tw:mr-56",
].join(" ");
const ICONED = "tw:[&]:inline-flex tw:[&]:items-center tw:[&]:gap-1.5";

const DEPTHS = [
  { value: "1", label: "Top folders" },
  { value: "2", label: "Two levels" },
  { value: "9", label: "Exact folders" },
];

type Depth = "1" | "2" | "9";

function ribbonPath(from: number, to: number, width: number): string {
  const start = NODE_WIDTH + 2;
  const end = width - NODE_WIDTH - 2;
  const middle = (start + end) / 2;
  return `M${start} ${from}C${middle} ${from} ${middle} ${to} ${end} ${to}`;
}

function folderWords(folder: string): string {
  return folder || "the top level";
}

function FolderBox(props: {
  node: FlowNode;
  uri: string;
  note: string;
  colour: string;
  isRight?: boolean;
  isDim: boolean;
}) {
  const { node, uri, note, colour, isRight, isDim } = props;
  const side = isRight ? { right: "0px" } : { left: "0px" };
  return (
    <a
      class={`${NODE}${isDim ? " aa-dim" : ""}`}
      href={browseRoute({ uri: `s3://${bucketOf(uri)}/${node.folder}` })}
      title={`${folderWords(node.folder)}: ${note}`}
      style={{
        ...side,
        top: `${node.y}px`,
        height: `${node.height}px`,
        width: `${NODE_WIDTH}px`,
        background: `color-mix(in srgb, ${colour} 16%, var(--surface))`,
        boxShadow: isRight ? `inset 3px 0 0 ${colour}` : `inset -3px 0 0 ${colour}`,
      }}
    >
      <b>{folderWords(node.folder)}</b>
      <small>{note}</small>
    </a>
  );
}

function Ribbons({ page }: { page: LookPage<Copies> }) {
  const [depth, setDepth] = useState<Depth>("1");
  const [pointed, setPointed] = useState<FolderTie | null>(null);
  const [box, width] = useWidth<HTMLDivElement>();
  const { body, uri } = page;
  const base = uri
    .slice(`s3://${bucketOf(uri)}/`.length)
    .split("/")
    .filter(Boolean).length;
  const flow = flowOf(tiesAt(body.ties, base + Number(depth)), FLOW_ROOM);
  const spare = new Set(body.spare_folders.map((each) => each.folder));
  const isDim = (folder: string, side: "source" | "target") => pointed !== null && pointed[side] !== folder;
  return (
    <Panel title="Who repeats whom" note="folders joined by the files they both hold" step={1}>
      <div class={`${TOOLS} tw:mb-2.5 tw:justify-between`}>
        <span>
          Kept in, by <b class="tw:text-ink">folder</b>
        </span>
        <Choices
          label="Folders"
          choices={DEPTHS as { value: Depth; label: string }[]}
          value={depth}
          onPick={setDepth}
        />
        <span>Copied again in</span>
      </div>
      <div ref={box} class="aa-an-ribbons tw:relative" style={{ height: `${flow.height}px` }}>
        <svg width={width} height={flow.height} class="tw:absolute tw:inset-0" aria-hidden="true">
          {flow.ribbons.map((ribbon) => (
            <path
              key={`${ribbon.tie.source}|${ribbon.tie.target}`}
              d={ribbonPath(ribbon.from, ribbon.to, width)}
              fill="none"
              stroke={SPARE}
              stroke-width={ribbon.thickness}
              opacity={pointed ? (pointed === ribbon.tie ? 0.6 : 0.1) : 0.3}
              onPointerEnter={() => setPointed(ribbon.tie)}
              onPointerLeave={() => setPointed(null)}
              class="tw:motion-safe:[transition:opacity_.2s]"
            >
              <title>{`${whole(ribbon.tie.copies.count)} files, ${humanSize(ribbon.tie.copies.size)}, ${money(ribbon.tie.cost)} a month`}</title>
            </path>
          ))}
        </svg>
        {flow.left.map((node) => (
          <FolderBox
            key={`a${node.folder}`}
            node={node}
            uri={uri}
            note="keeps the original"
            colour={KEEPS}
            isDim={isDim(node.folder, "source")}
          />
        ))}
        {flow.right.map((node) => (
          <FolderBox
            key={`b${node.folder}`}
            node={node}
            uri={uri}
            note={`${humanSize(node.size)} of copies${spare.has(node.folder) ? ", and nothing else" : ""}`}
            colour={SPARE}
            isRight
            isDim={isDim(node.folder, "target")}
          />
        ))}
      </div>
    </Panel>
  );
}

interface ListProps {
  page: LookPage<Copies>;
  ticked: ReadonlySet<string>;
  kept: Kept;
  onTick: (keys: string[], isOn: boolean) => void;
  onKeep: (group: number, key: string) => void;
}

function Group({ page, group, index, ticked, kept, onTick, onKeep }: ListProps & { group: CopyGroup; index: number }) {
  const bucket = bucketOf(page.uri);
  const keep = keptOf(group, index, kept);
  const now = Date.parse(page.read_at);
  return (
    <li class={GROUP}>
      <span class="tw:flex tw:items-center tw:gap-2 tw:min-w-0">
        <FileIcon kind={kindOfType(fileType(nameOfKey(keep)))} />
        <b class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{nameOfKey(keep)}</b>
        <span class="tw:text-muted tw:whitespace-nowrap">
          {`${group.files.length + group.more} times, ${humanSize(group.size)} each`}
        </span>
      </span>
      <span class="tw:text-muted tw:whitespace-nowrap">{`${money(group.cost_month)} a month to spare`}</span>
      {group.files.map((file) => {
        const isKept = file.key === keep;
        const uri = `s3://${bucket}/${file.key}`;
        return (
          <div key={file.key} class={FILE}>
            {isKept ? (
              <span class="tw:text-ok tw:grid tw:place-items-center" title="Kept">
                <Icon of={Check} size={15} />
              </span>
            ) : (
              <input
                type="checkbox"
                class="tw:m-0 tw:justify-self-center tw:accent-accent"
                checked={ticked.has(file.key)}
                aria-label={`Delete ${file.key}`}
                onChange={(event) => onTick([file.key], event.currentTarget.checked)}
              />
            )}
            <a
              class={`${PATH}${!isKept && ticked.has(file.key) ? " aa-gone" : ""}`}
              href={browseRoute({ uri: parentUri(uri), file: uri })}
              title={uri}
            >
              <span class="tw:text-muted">{folderOfKey(file.key)}</span>
              {nameOfKey(file.key)}
            </a>
            <span class="tw:text-muted tw:text-[.78rem] tw:whitespace-nowrap">
              {`${changedAgo(file.modified, now)}, ${classWords(file.storage_class)}`}
            </span>
            {isKept ? (
              <small class="tw:text-ok tw:whitespace-nowrap">
                {`Kept${kept[index] ? ": your choice" : `: ${group.why}`}`}
              </small>
            ) : (
              <button type="button" class={GHOST} onClick={() => onKeep(index, file.key)}>
                Keep this one
              </button>
            )}
          </div>
        );
      })}
      {group.more ? <small class="tw:text-muted">{`and ${whole(group.more)} more copies not listed`}</small> : null}
    </li>
  );
}

function Groups(props: ListProps) {
  const [most, setMost] = useState(FIRST_GROUPS);
  const { body } = props.page;
  const every = everyCopy(body.groups, props.kept);
  const isAll = every.every((key) => props.ticked.has(key));
  return (
    <Panel title="Every file stored more than once" note="the most bytes to spare first" step={2}>
      <div class={`${TOOLS} tw:mb-2`}>
        <button type="button" class={CHIP} onClick={() => props.onTick(every, !isAll)}>
          {isAll ? "Untick every copy" : `Tick every copy (${whole(every.length)})`}
        </button>
        {body.spare_folders.slice(0, 4).map((folder) => {
          const keys = every.filter((key) => folderOfKey(key) === folder.folder);
          const isOn = keys.length > 0 && keys.every((key) => props.ticked.has(key));
          return keys.length ? (
            <button
              key={folder.folder}
              type="button"
              class={`${CHIP}${isOn ? " aa-on" : ""}`}
              aria-pressed={isOn}
              onClick={() => props.onTick(keys, !isOn)}
            >
              {`All of ${folderWords(folder.folder)}, ${humanSize(folder.size)}`}
            </button>
          ) : null;
        })}
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {body.groups.slice(0, most).map((group, index) => (
          <Group key={group.files[0]?.key} {...props} group={group} index={index} />
        ))}
      </ul>
      {most < body.groups.length ? (
        <button type="button" class={CHIP} onClick={() => setMost(body.groups.length)}>
          {`Show all ${body.groups.length}`}
        </button>
      ) : null}
      {body.group_count > body.groups.length ? (
        <p class="tw:text-muted tw:text-[.84rem]">
          {`The ${body.groups.length} with the most to spare, of ${whole(body.group_count)}.`}
        </p>
      ) : null}
    </Panel>
  );
}

function Unsure({ page, onRead }: { page: LookPage<Copies>; onRead: string }) {
  const { unsure, method } = page.body;
  if (!unsure.count || method !== "etag") return null;
  return (
    <p class={`${B_NOTE} tw:flex tw:flex-wrap tw:items-center tw:gap-3`}>
      <span class="tw:flex-1 tw:min-w-[340px]">
        {`${whole(unsure.count)} more files have the same size as another but a different checksum. S3's checksum depends on how a file was uploaded, so some may still be copies: only their contents can tell.`}
      </span>
      <a class={`${GHOST} ${ICONED}`} href={onRead}>
        <Icon of={FileSearch} />
        Read them to be sure, 10 GB at most
      </a>
    </p>
  );
}

function CopiesBody({ page }: { page: LookPage<Copies> }) {
  const { body, uri } = page;
  const bucket = bucketOf(uri);
  const [kept, setKept] = useState<Kept>({});
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [hasScript, setScript] = useState(false);
  const total = tickedTotal(body.groups, ticked, kept);
  const tick = (keys: string[], isOn: boolean) => {
    const next = new Set(ticked);
    for (const key of keys) isOn ? next.add(key) : next.delete(key);
    setTicked(next);
  };
  const keep = (group: number, key: string) => {
    setKept({ ...kept, [group]: key });
    tick([key], false);
  };
  const mirror = mirrorOf(body.ties);
  const compare = mirror
    ? analyticsRoute(`s3://${bucket}/${mirror.source}`, COMPARE_LOOK, { other: `s3://${bucket}/${mirror.target}` })
    : "";
  const script = hasScript ? deleteScript(bucket, body.groups, ticked, kept) : "";
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        links={
          compare
            ? [{ label: `Compare ${mirror?.source || "the bucket"} with its copy`, href: compare, isPrimary: false }]
            : []
        }
      />
      <Unsure page={page} onRead={analyticsRoute(uri, DUPLICATES_LOOK, { method: "hash" })} />
      {body.groups.length ? (
        <>
          <Ribbons page={page} />
          <Groups page={page} ticked={ticked} kept={kept} onTick={tick} onKeep={keep} />
          {hasScript && total.files ? (
            <Panel title="Delete them" note="a script to run yourself: nothing here deletes a file" step={0}>
              <Code text={script} />
              {body.versioning === "Enabled" ? (
                <p class="tw:text-muted tw:text-[.85rem] tw:mb-0">
                  Versioning is on: a deleted copy stays as an old version, still billed, until a rule clears those (see
                  Old versions).
                </p>
              ) : null}
            </Panel>
          ) : null}
          {total.files ? (
            <div class={`${TOTAL} ${OV_ENTER}`} role="status">
              <span>
                <b>{`${whole(total.files)} ${total.files === 1 ? "copy" : "copies"} ticked`}</b>
                {`: ${humanSize(total.size)}, ${money(total.cost)} a month`}
              </span>
              <span class="tw:flex tw:gap-2 tw:ml-auto">
                <button type="button" class={`${GHOST} ${ICONED}`} onClick={() => setTicked(new Set())}>
                  <Icon of={X} />
                  Untick all
                </button>
                {hasScript ? (
                  <button
                    type="button"
                    class={`${GHOST} ${ICONED}`}
                    onClick={() => saveText("delete-copies.py", script)}
                  >
                    <Icon of={Download} />
                    Download it
                  </button>
                ) : (
                  <button type="button" class={RUN} onClick={() => setScript(true)}>
                    Write the script
                  </button>
                )}
              </span>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export function DuplicatesLook({ uri, options }: LookProps) {
  const isReading = options.method === "hash" || options.method === "content";
  const read = useLook<Copies>("duplicates", uri, { method: isReading ? "hash" : "etag" });
  return (
    <LookFrame
      read={read}
      doing={isReading ? `Reading the files that could be copies below ${uri}` : `Comparing every file below ${uri}`}
      reads={
        read.page?.body.files_read
          ? `names and checksums, and ${humanSize(read.page.body.bytes_read)} of ${whole(read.page.body.files_read)} files`
          : "names, sizes and checksums only"
      }
    >
      {(page) => <CopiesBody page={page} />}
    </LookFrame>
  );
}

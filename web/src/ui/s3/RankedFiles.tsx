/**
 * S3's largest, newest and oldest files, drawn by the page from GET /api/s3/ranked rather than as the notebook's
 * table: the answer in one sentence, the few numbers that matter, the storage classes as one bar, then the files in
 * order (the newest under a heading per day, the oldest per age), each with its type's icon, its folder dimmed, a bar
 * of its size, when it changed, its storage class and what it costs a month, and a click opening it in the browser.
 * The findings and the next calls follow. It reads one listing and changes nothing.
 */

import { RefreshCw } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { RankedFile, RankedPage, RankingName } from "../../api/s3ranked";
import type { Service } from "../../api/types";
import { ActionsContext, CallChip } from "../../blocks/actions";
import { Cards, Findings, Verdict } from "../../blocks/Shared";
import type { Action, Card, Tone } from "../../blocks/types";
import { changedAgo, readAgo } from "../../lib/ago";
import { kindOfType } from "../../lib/fileKinds";
import { browseRoute } from "../../lib/folder";
import { humanSize } from "../../lib/progress";
import type { ClassPart, FileGroup } from "../../lib/ranked";
import {
  askedCount,
  barShare,
  classParts,
  classTone,
  classWords,
  fileGroups,
  fileType,
  folderWords,
  rankedAddress,
} from "../../lib/ranked";
import { money } from "../../lib/s3Plans";
import { Icon } from "../Icon";
import { GHOST, OV_H, PILL, SPIN, SR, STATUS } from "../look";
import { Trouble } from "../nim/Said";
import { useRead } from "../useRead";
import { FileIcon } from "./FileIcon";

const RANKED = "aa-ranked tw:flex tw:flex-col tw:gap-4.5 tw:mt-4.5";
const SECTION = "aa-ranked-part tw:py-3.5 tw:px-4 tw:border tw:border-line tw:rounded-xl tw:bg-surface";
const SPLIT = [
  "aa-ranked-split tw:flex tw:h-2.5 tw:gap-[2px] tw:rounded-full tw:overflow-hidden tw:bg-paper",
  "tw:[&_span]:h-full tw:[&_span]:min-w-[3px]",
].join(" ");
const SWATCH = [
  "aa-ranked-swatch tw:[&.aa-sc-standard]:bg-accent tw:[&.aa-sc-infrequent]:bg-[var(--ft-table)]",
  "tw:[&.aa-sc-tiering]:bg-[var(--ft-data)] tw:[&.aa-sc-archive]:bg-[var(--ft-array)]",
  "tw:[&.aa-sc-other]:bg-muted",
].join(" ");
const LEGEND = [
  "aa-ranked-legend tw:flex tw:flex-wrap tw:gap-x-4.5 tw:gap-y-1 tw:mt-2 tw:mb-0 tw:mx-0 tw:p-0 tw:list-none",
  "tw:text-[.85rem] tw:text-muted tw:[&_b]:text-ink tw:[&_b]:font-semibold",
].join(" ");
const DOT = "tw:inline-block tw:w-2 tw:h-2 tw:rounded-full tw:mr-1.5 tw:[vertical-align:1px]";
const TABLE = [
  "aa-ranked-table tw:w-full tw:[border-collapse:collapse] tw:text-[.9rem]",
  "tw:[&_th]:py-1.5 tw:[&_th]:px-2 tw:[&_th]:text-muted tw:[&_th]:text-[.72rem] tw:[&_th]:font-semibold",
  "tw:[&_th]:[letter-spacing:.06em] tw:[&_th]:uppercase tw:[&_th]:text-left tw:[&_th]:border-b",
  "tw:[&_th]:border-b-line tw:[&_td]:py-[7px] tw:[&_td]:px-2 tw:[&_td]:border-b tw:[&_td]:border-b-line",
  "tw:[&_td]:[vertical-align:middle] tw:[&_tr:last-child_td]:border-b-0 tw:[&_.aa-num]:text-right",
  "tw:[&_.aa-num]:whitespace-nowrap tw:[&_.aa-num]:[font-variant-numeric:tabular-nums]",
  "tw:[&_tbody_tr:hover]:bg-paper",
].join(" ");
const GROUP_ROW = [
  "aa-ranked-group tw:[&_td]:pt-3.5 tw:[&_td]:text-[.78rem] tw:[&_td]:font-semibold tw:[&_td]:text-muted",
  "tw:[&_td]:[letter-spacing:.05em] tw:[&_td]:uppercase tw:[&_td_span]:font-normal tw:[&_td_span]:normal-case",
  "tw:[&_td_span]:[letter-spacing:0] tw:[&:hover]:bg-transparent",
].join(" ");
const NAME = [
  "aa-ranked-name tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-ink tw:no-underline",
  "tw:[&:hover_.aa-ranked-file]:text-accent tw:[&:hover_.aa-ranked-file]:underline",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:rounded-md",
].join(" ");
const PATH = "tw:flex tw:min-w-0 tw:font-mono tw:text-[.86rem] tw:whitespace-nowrap";
const FOLDER = "aa-ranked-folder tw:text-muted tw:overflow-hidden tw:text-ellipsis tw:[direction:rtl] tw:text-left";
const BAR = "aa-ranked-bar tw:w-[110px] tw:h-1.5 tw:rounded-full tw:bg-paper tw:overflow-hidden";
const BAR_FILL = "tw:block tw:h-full tw:rounded-full tw:bg-accent tw:opacity-70";
const FLAGS = "tw:flex tw:gap-1.5 tw:flex-nowrap tw:whitespace-nowrap";
const NEXT = [
  "aa-ranked-next tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-2 tw:text-[.9rem]",
  "tw:[&_li]:flex tw:[&_li]:flex-wrap tw:[&_li]:items-baseline tw:[&_li]:gap-2 tw:[&_span]:text-muted",
].join(" ");

const RANK_WORDS: Record<RankingName, string> = { largest: "largest", newest: "newest", oldest: "oldest" };
const WHEN_HEADING: Record<RankingName, string> = { largest: "Changed", newest: "Changed", oldest: "Last changed" };

interface RankedProps {
  service: Service;
  ranking: RankingName;
  args: Record<string, string>;
  /** Grows by one each time the form asks for the same ranking again, so it's read afresh. */
  again: number;
  onAction: (action: Action) => void;
}

function shareWords(part: number, whole: number): string {
  if (!whole) return "";
  const share = (100 * part) / whole;
  return share >= 1 ? `${Math.round(share)}% of ${humanSize(whole)}` : `under 1% of ${humanSize(whole)}`;
}

function rankedCards(page: RankedPage, now: number): Card[] {
  const cards: Card[] = [
    { label: "Files listed", value: page.scanned_files.toLocaleString("en-US"), tone: "" },
    { label: `The ${page.n} ${RANK_WORDS[page.ranking]}`, value: humanSize(page.top_bytes), tone: "" },
    { label: "Their storage", value: `${money(page.top_cost_month)}/mo`, tone: "" },
  ];
  const first = page.files[0];
  if (page.ranking === "largest") {
    cards.push({
      label: "Share of the folder",
      value: shareWords(page.top_bytes, page.scanned_bytes) || "–",
      tone: "",
    });
  } else if (first) {
    const label = page.ranking === "newest" ? "Newest change" : "Oldest change";
    cards.push({ label, value: changedAgo(first.modified, now), tone: "" });
  }
  if (page.stale) {
    const tone: Tone = page.stale.saving >= 1 ? "warn" : "";
    cards.push({ label: "Old, still in Standard", value: `${humanSize(page.stale.size)}`, tone });
  }
  return cards;
}

function ClassSplit({ parts }: { parts: ClassPart[] }) {
  if (!parts.length) return null;
  return (
    <section class={SECTION} aria-label="Storage classes">
      <h3 class={OV_H}>Where they're stored</h3>
      <div
        class={SPLIT}
        role="img"
        aria-label={parts.map((part) => `${part.words} ${humanSize(part.size)}`).join(", ")}
      >
        {parts.map((part) => (
          <span
            key={part.storageClass}
            class={`${SWATCH} aa-sc-${part.tone}`}
            style={{ flexGrow: part.share, flexBasis: 0 }}
            title={`${part.words}: ${humanSize(part.size)} in ${part.files.toLocaleString("en-US")} files`}
          />
        ))}
      </div>
      <ul class={LEGEND}>
        {parts.map((part) => (
          <li key={part.storageClass}>
            <span class={`${DOT} ${SWATCH} aa-sc-${part.tone}`} aria-hidden="true" />
            <b>{part.words}</b> {humanSize(part.size)} · {part.files.toLocaleString("en-US")}{" "}
            {part.files === 1 ? "file" : "files"}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FileRow({
  file,
  place,
  largest,
  now,
  bucket,
}: {
  file: RankedFile;
  place: number;
  largest: number;
  now: number;
  bucket: string;
}) {
  const href = browseRoute({ uri: `s3://${bucket}/${file.folder}`, file: file.key });
  return (
    <tr class="aa-ranked-row">
      <td class="aa-num tw:text-muted tw:w-8">{place}</td>
      <td class="tw:max-w-0 tw:w-full">
        <a class={NAME} href={href} title={file.uri}>
          <FileIcon kind={kindOfType(fileType(file.name))} />
          <span class={PATH}>
            {file.folder ? (
              <span class={FOLDER}>
                <bdi dir="ltr">{file.folder}</bdi>
              </span>
            ) : null}
            <span class="aa-ranked-file tw:flex-none">{file.name}</span>
          </span>
        </a>
      </td>
      <td>
        <span class={BAR} aria-hidden="true">
          <span class={BAR_FILL} style={{ width: `${barShare(file.size, largest) * 100}%` }} />
        </span>
      </td>
      <td class="aa-num">{humanSize(file.size)}</td>
      <td class="aa-num tw:text-muted" title={file.modified}>
        {changedAgo(file.modified, now)}
      </td>
      <td>
        <span class={FLAGS}>
          <span class={`${PILL} aa-sc-pill`} title={file.storage_class}>
            <span class={`${DOT} ${SWATCH} aa-sc-${classTone(file.storage_class)}`} aria-hidden="true" />
            {classWords(file.storage_class)}
          </span>
          {file.is_stale && file.storage_class === "STANDARD" ? (
            <span class={`${PILL} aa-tone-warn`} title="Unchanged for over a year and still in Standard">
              over a year
            </span>
          ) : null}
          {file.looks_unfinished ? (
            <span class={`${PILL} aa-tone-bad`} title="Empty, or a temporary name: a job that didn't finish?">
              unfinished?
            </span>
          ) : null}
        </span>
      </td>
      <td class="aa-num">{money(file.cost_month)}</td>
    </tr>
  );
}

function GroupRows({
  group,
  startsAt,
  largest,
  now,
  bucket,
}: {
  group: FileGroup;
  startsAt: number;
  largest: number;
  now: number;
  bucket: string;
}) {
  return (
    <>
      {group.label ? (
        <tr class={GROUP_ROW}>
          <td colSpan={7}>
            {group.label}{" "}
            <span>
              · {group.files.length} {group.files.length === 1 ? "file" : "files"}, {humanSize(group.size)}
            </span>
          </td>
        </tr>
      ) : null}
      {group.files.map((file, index) => (
        <FileRow key={file.key} file={file} place={startsAt + index} largest={largest} now={now} bucket={bucket} />
      ))}
    </>
  );
}

function FileTable({ page, now }: { page: RankedPage; now: number }) {
  const largest = Math.max(0, ...page.files.map((file) => file.size));
  const groups = fileGroups(page.files, page.ranking, now);
  return (
    <section class={SECTION} aria-label="Files">
      <h3 class={OV_H}>{`The ${page.n} ${RANK_WORDS[page.ranking]} files`}</h3>
      <table class={TABLE}>
        <thead>
          <tr>
            <th class="aa-num">#</th>
            <th>File</th>
            <th>
              <span class={SR}>Size bar</span>
            </th>
            <th class="aa-num">Size</th>
            <th class="aa-num">{WHEN_HEADING[page.ranking]}</th>
            <th>Storage</th>
            <th class="aa-num">A month</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, index) => (
            <GroupRows
              key={`${group.label}-${index}`}
              group={group}
              startsAt={group.first}
              largest={largest}
              now={now}
              bucket={page.bucket}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function NextSteps({ page }: { page: RankedPage }) {
  if (!page.next.length) return null;
  return (
    <section class={SECTION} aria-label="Next">
      <h3 class={OV_H}>Worth running next</h3>
      <ul class={NEXT}>
        {page.next.map((step) => (
          <li key={step.call}>
            <CallChip action={step.action} />
            <span>{step.why}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RankedBody({ page }: { page: RankedPage }) {
  const now = Date.parse(page.read_at);
  return (
    <>
      <Verdict block={{ ...page.verdict, tone: (page.verdict.tone || "info") as Tone }} />
      <Cards block={{ kind: "cards", items: rankedCards(page, now) }} />
      {page.lead ? (
        <p class="aa-ranked-lead tw:m-0 tw:text-muted tw:text-[.9rem]">
          Most are in <code class="tw:text-ink">{folderWords(page.lead.folder)}</code>: {page.lead.files} files,{" "}
          {humanSize(page.lead.size)}.
        </p>
      ) : null}
      <ClassSplit parts={classParts(page.classes)} />
      {page.files.length ? <FileTable page={page} now={now} /> : null}
      <Findings block={{ kind: "findings", items: page.findings, empty: "" }} />
      <NextSteps page={page} />
    </>
  );
}

/** The ranking a command page shows in place of the notebook's report, read again when the form asks. */
export function RankedFiles({ service, ranking, args, again, onAction }: RankedProps) {
  const uri = args.uri ?? "";
  const address = uri ? rankedAddress(uri, ranking, askedCount(args.n)) : null;
  const { data, error, reading, readAgain } = useRead<RankedPage>(address);
  const asked = useRef(again);
  useEffect(() => {
    if (again === asked.current) return;
    asked.current = again;
    readAgain();
  }, [again]);

  const actions = { offered: new Set(service.commands.map((command) => command.name)), run: onAction };
  if (!uri) return <p class={STATUS}>Give a bucket or folder (s3://bucket/folder/) and press Run.</p>;
  return (
    <ActionsContext.Provider value={actions}>
      <div class={RANKED}>
        <p class={STATUS} role="status">
          {reading ? (
            <>
              <span class={SPIN} aria-hidden="true" /> {`Listing every file under ${uri}…`}
            </>
          ) : data ? (
            <>
              {`Listed ${readAgo(data.read_at)}.`}
              <button class={GHOST} type="button" onClick={readAgain}>
                <Icon of={RefreshCw} />
                List again
              </button>
            </>
          ) : null}
        </p>
        {error ? <Trouble>{`Couldn't list ${uri}: ${error}`}</Trouble> : null}
        {data ? <RankedBody page={data} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

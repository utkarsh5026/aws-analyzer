/**
 * SageMaker's Disk tab: how full the disk is and what's safe to clear, what fills it as a map (caches and trash in
 * amber, a folder opening into its own map), the command that clears each cache, and the largest files with the ones
 * nobody has touched for months, cheaper in S3. Nothing here deletes anything.
 */

import type { BigFile, DiskPage, DiskTile } from "../../api/sagemaker";
import { CopyButton } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import { DISK_TAB, dollars, sagemakerPage } from "../../lib/sagemakerPage";
import { squarify } from "../../lib/treemap";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { QUIET } from "../look";
import { Nothing } from "../nim/Said";
import { VerdictPanel, whole } from "../overview/Parts";
import { Boxed, Figure, NUMBER, Panel, STACK, Strip, TABLE, TWO } from "./parts";

const PERCENT = 100;
const MAP_ASPECT = 2.1;
const SMALLEST_NAMED = 0.018;
const BIG_SHARE = 0.25;
const TILE = [
  "aa-sm-tile tw:absolute tw:flex tw:flex-col tw:border-2 tw:border-surface tw:rounded-lg",
  "tw:overflow-hidden tw:text-[.76rem] tw:text-ink! tw:no-underline tw:[&_b]:font-semibold tw:[&_b]:text-[.8rem]",
  "tw:[&_*]:overflow-hidden tw:[&_*]:text-ellipsis tw:[&_*]:whitespace-nowrap",
  "tw:motion-safe:[transition:opacity_.15s] tw:[&:is(a):hover]:opacity-80",
].join(" ");

function tileColour(tile: DiskTile, share: number): string {
  if (tile.kind === "clearable") return "var(--warn-soft)";
  const strength = share > BIG_SHARE ? 34 : 17;
  return `color-mix(in srgb, var(--accent) ${strength}%, var(--surface))`;
}

function SpaceMap({ page }: { page: DiskPage }) {
  const byLabel = new Map(page.tiles.map((tile) => [tile.label, tile]));
  const parts = page.tiles.map((tile) => ({ label: tile.label, value: tile.size, target: tile.path }));
  return (
    <div class="aa-sm-map tw:relative tw:w-full" style={{ aspectRatio: String(MAP_ASPECT) }}>
      {squarify(parts, MAP_ASPECT).map((each) => {
        const tile = byLabel.get(each.label) as DiskTile;
        const style = {
          left: `${each.x * PERCENT}%`,
          top: `${each.y * PERCENT}%`,
          width: `${each.width * PERCENT}%`,
          height: `${each.height * PERCENT}%`,
          background: tileColour(tile, each.share),
        };
        const face = each.share >= SMALLEST_NAMED && (
          <>
            <b>{tile.label}</b>
            <span>{humanSize(tile.size)}</span>
          </>
        );
        const look = face ? `${TILE} tw:py-1.5 tw:px-2` : TILE;
        const title = `${tile.label}: ${humanSize(tile.size)}`;
        return tile.kind === "folder" && tile.path ? (
          <a
            key={tile.label}
            class={look}
            style={style}
            title={title}
            href={sagemakerPage(DISK_TAB, { path: tile.path })}
          >
            {face}
          </a>
        ) : (
          <div key={tile.label} class={look} style={style} title={title}>
            {face}
          </div>
        );
      })}
    </div>
  );
}

function Clearable({ page }: { page: DiskPage }) {
  return (
    <Panel title="Safe to clear" note="never deleted for you" step={3}>
      {page.clearable.length ? (
        <div class="tw:flex tw:flex-col tw:gap-3">
          {page.clearable.map((part) => (
            <div key={part.what} title={part.why}>
              <p class="tw:flex tw:justify-between tw:mt-0 tw:mb-1.5 tw:text-[.86rem]">
                <b class="tw:font-semibold tw:first-letter:uppercase">{part.what}</b>
                <span class={NUMBER}>{humanSize(part.size)}</span>
              </p>
              <Command text={part.command} />
            </div>
          ))}
        </div>
      ) : (
        <p class={QUIET}>No caches or trash worth clearing here.</p>
      )}
    </Panel>
  );
}

function FileRow({ file }: { file: BigFile }) {
  return (
    <tr>
      <td class="tw:font-mono tw:text-[.78rem] tw:[overflow-wrap:anywhere]">{file.path}</td>
      <td class="tw:whitespace-nowrap">{changedAgo(file.modified) || "—"}</td>
      <td class="tw:whitespace-nowrap">
        {file.is_stale ? (
          <span class="tw:inline-flex tw:items-center tw:gap-2">
            <Pill label="Move to S3" tone="warn" />
            <CopyButton text={file.move} label="Copy the command" />
          </span>
        ) : null}
      </td>
      <td class={NUMBER}>{humanSize(file.size)}</td>
    </tr>
  );
}

function staleWords(page: DiskPage): string {
  if (!page.stale) return "";
  const files = `${whole(page.stale)} not touched in 90 days: ${humanSize(page.stale_size)}`;
  return `${files} cost ${dollars(page.stale_here_month)} a month here, ${dollars(page.stale_s3_month)} in S3`;
}

function LargestFiles({ page }: { page: DiskPage }) {
  return (
    <Panel title="Largest files" note={staleWords(page)} step={4}>
      {page.largest.length ? (
        <table class={TABLE}>
          <thead>
            <tr>
              <th>File</th>
              <th>Last changed</th>
              <th />
              <th class="tw:text-right!">Size</th>
            </tr>
          </thead>
          <tbody>
            {page.largest.map((file) => (
              <FileRow key={file.path} file={file} />
            ))}
          </tbody>
        </table>
      ) : (
        <Nothing>No files here.</Nothing>
      )}
    </Panel>
  );
}

function sizeOf(bytes: number | null): { number: string; unit: string } {
  const [number = "—", unit = ""] = bytes === null ? ["—"] : humanSize(bytes).split(" ");
  return { number, unit };
}

function Numbers({ page }: { page: DiskPage }) {
  const free = sizeOf(page.free);
  const measured = sizeOf(page.measured);
  const clearable = sizeOf(page.clearable_size);
  const stale = sizeOf(page.stale_size);
  return (
    <Strip>
      <Figure
        label="Free"
        tone={page.verdict.tone}
        unit={free.unit}
        about={page.total ? `of ${humanSize(page.total)}, ${page.label}` : "the disk couldn't be measured"}
      >
        {free.number}
      </Figure>
      <Figure label="In this folder" unit={measured.unit} about={page.path}>
        {measured.number}
      </Figure>
      <Figure label="Safe to clear" unit={clearable.unit} about="caches and trash">
        {clearable.number}
      </Figure>
      <Figure
        label="Not touched in 90 days"
        unit={stale.unit}
        about={page.stale ? `${whole(page.stale)} files, cheaper in S3` : "nothing big enough to move"}
      >
        {stale.number}
      </Figure>
      {page.bigger ? (
        <Figure label={`A ${page.bigger.size_gb} GB disk`} unit="a month" about="it can't shrink later">
          {`+${dollars(page.bigger.extra_month)}`}
        </Figure>
      ) : null}
    </Strip>
  );
}

function MapPanel({ page }: { page: DiskPage }) {
  const isDeeper = page.path !== page.home;
  return (
    <Panel
      title={
        isDeeper ? (
          <>
            {"What fills "}
            <code class="tw:font-mono tw:text-[.84rem]">{page.path}</code>
          </>
        ) : (
          "What fills it"
        )
      }
      note="amber is safe to clear"
    >
      {page.tiles.length ? <SpaceMap page={page} /> : <p class={QUIET}>Nothing in this folder takes any space.</p>}
      <p class={`${QUIET} tw:mt-2.5! tw:mb-0!`}>
        {isDeeper ? <a href={sagemakerPage(DISK_TAB)}>Back to the whole disk</a> : "Click a folder to look inside it."}
        {page.truncated ? ` It stopped after ${whole(page.files_counted)} files, so folders may be bigger.` : ""}
      </p>
    </Panel>
  );
}

export function Disk({ page }: { page: DiskPage }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={[]} />
      <Numbers page={page} />
      <div class={TWO}>
        <MapPanel page={page} />
        <div class={STACK}>
          <Clearable page={page} />
          {page.bigger ? (
            <Panel title="Need more room?" step={4}>
              <Boxed>
                <p>{`A ${page.bigger.size_gb} GB disk costs ${dollars(page.bigger.extra_month)} more a month. It can't be made smaller again.`}</p>
                <Command text={page.bigger.command} />
              </Boxed>
            </Panel>
          ) : null}
        </div>
      </div>
      <LargestFiles page={page} />
    </>
  );
}

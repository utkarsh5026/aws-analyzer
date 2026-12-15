/**
 * The folder open in the S3 browser, beside its list when no file is picked: where its space goes (a treemap by
 * subfolder when everything below it is listed, else by file type), what changed since the last visit (kept in this
 * browser, so nothing more is read), and when its files last changed. Everything comes from what's listed already.
 */

import type { BrowsedEntry } from "../../api/types";
import { changedAgo } from "../../lib/ago";
import { browseRoute } from "../../lib/folder";
import { type Changes, hasChanges, spaceBySubfolder, spaceByType } from "../../lib/folderLook";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { foldParts, squarify, type Tile } from "../../lib/treemap";
import { QUIET } from "../look";
import { useMinuteClock } from "../useClock";
import { FileIcon } from "./FileIcon";
import { FolderZip } from "./FolderZip";
import type { Listing } from "./useFolder";

const TM_NAME = "aa-tm-name tw:overflow-hidden tw:font-mono tw:font-semibold tw:text-ellipsis tw:whitespace-nowrap";
const TM_TILE = [
  "aa-tm-tile tw:absolute tw:flex tw:flex-col tw:justify-end tw:gap-[1px] tw:py-1.5 tw:px-[7px]",
  "tw:overflow-hidden tw:border-2 tw:border-paper tw:rounded-md tw:bg-accent-soft tw:text-ink",
  "tw:no-underline tw:text-[.74rem] tw:leading-[1.25]",
  "tw:[&:nth-child(3n_+_2)]:[background:color-mix(in_srgb,var(--ft-table)_16%,var(--surface))]",
  "tw:[&:is(html_*):nth-child(3n)]:[background:color-mix(in_srgb,var(--ft-data)_16%,var(--surface))]",
].join(" ");
const FP_PART = [
  "aa-fp-part tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-2 tw:[&_h3]:text-muted tw:[&_h3]:text-[.74rem]",
  "tw:[&_h3]:font-semibold tw:[&_h3]:[letter-spacing:.06em] tw:[&_h3]:uppercase tw:[&_p]:mt-0",
  "tw:[&_p]:mx-0 tw:[&_p]:mb-1 tw:[&_p]:text-[.86rem] tw:[&_a]:text-accent",
].join(" ");
const FP_NAMES = "aa-fp-names tw:text-muted tw:[overflow-wrap:anywhere] tw:[&_span]:text-ink tw:[&_span]:font-semibold";
const S3_PANEL = [
  "aa-s3-panel tw:[container:aa-s3-panel_/_inline-size] tw:sticky tw:top-17.5 tw:flex tw:flex-col",
  "tw:gap-2.5 tw:min-w-0 tw:max-h-[calc(100vh_-_90px)] tw:py-3.5 tw:px-4 tw:overflow-auto tw:border",
  "tw:border-line tw:rounded-xl tw:bg-paper tw:[box-shadow:var(--shadow)]",
  "tw:[@media(max-width:1100px)]:static tw:[@media(max-width:1100px)]:max-h-none",
  "tw:[&:has(.aa-pv-full)]:z-60",
].join(" ");
const S3_PANEL_NAME = [
  "aa-s3-panel-name tw:flex-1 tw:min-w-0 tw:[&_p]:m-0 tw:[&_p]:overflow-hidden tw:[&_p]:text-ellipsis",
  "tw:[&_p]:whitespace-nowrap tw:[&_p:first-child]:[font:600_.95rem_var(--mono)]",
].join(" ");
const FP_MORE = [
  "aa-fp-more tw:[&_a]:text-accent tw:m-0 tw:pt-2.5 tw:border-t tw:border-t-line tw:text-muted",
  "tw:text-[.82rem]",
].join(" ");

const MOST_TILES = 12;
const MAP_ASPECT = 1.6;
const SHOWN_NAMES = 5;
const PERCENT = 100;
const LABELLED_SHARE = 0.04;

interface PanelProps {
  listing: Listing;
  bucket: string;
  prefix: string;
  /** What changed since the last visit; null on a first visit, undefined while the folder is still being listed. */
  changes: Changes | null | undefined;
}

function percent(share: number): string {
  return share < 0.01 ? "<1%" : `${Math.round(share * PERCENT)}%`;
}

function TileBox({ tile, deep }: { tile: Tile; deep: boolean }) {
  const style = {
    left: `${tile.x * PERCENT}%`,
    top: `${tile.y * PERCENT}%`,
    width: `${tile.width * PERCENT}%`,
    height: `${tile.height * PERCENT}%`,
  };
  const words = `${tile.label}: ${humanSize(tile.value)}, ${percent(tile.share)}`;
  const label =
    tile.share >= LABELLED_SHARE ? (
      <>
        <span class={TM_NAME}>{tile.label}</span>
        <span class="aa-tm-size tw:text-muted tw:whitespace-nowrap">{`${humanSize(tile.value)} · ${percent(tile.share)}`}</span>
      </>
    ) : null;
  if (!tile.target) {
    return (
      <div class={TM_TILE} style={style} title={words}>
        {label}
      </div>
    );
  }
  return (
    <a
      class={`${TM_TILE} aa-tm-link tw:hover:[outline:2px_solid_var(--accent)] tw:hover:[outline-offset:-2px]`}
      style={style}
      title={words}
      href={browseRoute({ uri: tile.target, deep })}
    >
      {label}
    </a>
  );
}

function SpaceMap({ tiles, deep }: { tiles: Tile[]; deep: boolean }) {
  const [only] = tiles;
  if (!only) return <p class={QUIET}>No files here take any space.</p>;
  if (tiles.length === 1) return <p>{`All of it, ${humanSize(only.value)}, is ${only.label}.`}</p>;
  return (
    <div
      class="aa-tm tw:relative tw:w-full tw:overflow-hidden tw:rounded-lg tw:bg-paper-2"
      style={{ aspectRatio: String(MAP_ASPECT) }}
    >
      {tiles.map((tile) => (
        <TileBox key={tile.label} tile={tile} deep={deep} />
      ))}
    </div>
  );
}

function Space({ listing, bucket, prefix }: { listing: Listing; bucket: string; prefix: string }) {
  const parts = listing.deep ? spaceBySubfolder(listing.entries, bucket, prefix) : spaceByType(listing.entries);
  const tiles = squarify(foldParts(parts, MOST_TILES), MAP_ASPECT);
  const heading = listing.deep ? "Where the space goes, by folder" : "Where the space goes at this level, by type";
  return (
    <section class={FP_PART}>
      <h3>{heading}</h3>
      <SpaceMap tiles={tiles} deep={listing.deep} />
      {listing.deep ? null : (
        <p class={QUIET}>
          <a href={browseRoute({ uri: listing.uri, deep: true })}>Include subfolders</a>
          {" to see which folders take the space (it lists everything below this one)."}
        </p>
      )}
    </section>
  );
}

function grownWords(grown: number): string {
  if (!grown) return "the same size";
  return grown > 0 ? `${humanSize(grown)} bigger` : `${humanSize(-grown)} smaller`;
}

function nameOf(key: string): string {
  return key.split("/").at(-1) ?? key;
}

function ChangeList({ title, keys }: { title: string; keys: string[] }) {
  if (!keys.length) return null;
  const shown = keys.slice(0, SHOWN_NAMES);
  return (
    <p class={FP_NAMES}>
      <span>{title}</span> {shown.map(nameOf).join(", ")}
      {keys.length > shown.length ? ` and ${(keys.length - shown.length).toLocaleString("en-US")} more` : ""}
    </p>
  );
}

function SinceLastVisit({ changes, listing }: { changes: Changes | null | undefined; listing: Listing }) {
  const now = useMinuteClock();
  const since = changes ? changedAgo(new Date(changes.since).toISOString(), now) : "";
  let body = <p class={QUIET}>Waiting for the whole folder to be listed…</p>;
  if (listing.stopped) body = <p class={QUIET}>Too much is listed here to compare visits; List more goes on.</p>;
  else if (changes === null) {
    body = <p class={QUIET}>The first visit here in this browser: the next one says what changed.</p>;
  } else if (changes && !hasChanges(changes)) {
    body = <p>{`Nothing changed since ${since}.`}</p>;
  } else if (changes) {
    const counts = `${changes.added.length} new, ${changes.removed.length} gone, ${changes.changed.length} changed`;
    body = (
      <>
        <p class="aa-fp-changed tw:font-semibold">{`Since ${since}: ${counts}, ${grownWords(changes.grown)}.`}</p>
        <ChangeList title="New:" keys={changes.added} />
        <ChangeList title="Changed:" keys={changes.changed} />
        <ChangeList title="Gone:" keys={changes.removed} />
      </>
    );
  }
  return (
    <section class={FP_PART}>
      <h3>Since your last visit</h3>
      {body}
    </section>
  );
}

function newestAndOldest(entries: BrowsedEntry[]): [string, string] {
  const times = entries.filter((entry) => entry.kind === "file" && entry.modified).map((entry) => entry.modified ?? "");
  if (!times.length) return ["", ""];
  times.sort();
  return [times.at(-1) ?? "", times[0] ?? ""];
}

function Dates({ listing }: { listing: Listing }) {
  const now = useMinuteClock();
  const [newest, oldest] = newestAndOldest(listing.entries);
  if (!newest) return null;
  return (
    <section class={FP_PART}>
      <h3>When its files changed</h3>
      <p>{`The newest ${changedAgo(newest, now)}, the oldest ${changedAgo(oldest, now)}.`}</p>
    </section>
  );
}

/** The folder's panel. */
export function FolderPanel({ listing, bucket, prefix, changes }: PanelProps) {
  const name = prefix ? prefix.replace(/\/$/, "").split("/").at(-1) : bucket;
  return (
    <aside class={`${S3_PANEL} aa-fp tw:[&]:gap-3.5`} aria-label={`The folder ${name}`}>
      <div class="aa-s3-panel-head tw:flex tw:items-center tw:gap-2.5">
        <FileIcon kind={prefix ? "folder" : "bucket"} size={24} />
        <div class={S3_PANEL_NAME}>
          <p>{prefix ? `${name}/` : name}</p>
          <p class={QUIET}>{listing.deep ? "Everything below it" : "This level"}</p>
        </div>
      </div>
      <FolderZip uri={`s3://${bucket}/${prefix}`} name={name ?? bucket} />
      <Space listing={listing} bucket={bucket} prefix={prefix} />
      <SinceLastVisit changes={changes} listing={listing} />
      <Dates listing={listing} />
      <p class={FP_MORE}>
        <a href={routeFor("s3", "summary", { uri: listing.uri, run: "1" })}>The full report of what takes the space</a>
        {" reads every file below it, with storage classes, ages and what they cost."}
      </p>
    </aside>
  );
}

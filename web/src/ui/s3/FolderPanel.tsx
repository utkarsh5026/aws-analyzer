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
import { FileIcon } from "./FileIcon";
import { FolderZip } from "./FolderZip";
import type { Listing } from "./useFolder";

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
        <span class="aa-tm-name">{tile.label}</span>
        <span class="aa-tm-size">{`${humanSize(tile.value)} · ${percent(tile.share)}`}</span>
      </>
    ) : null;
  if (!tile.target) {
    return (
      <div class="aa-tm-tile" style={style} title={words}>
        {label}
      </div>
    );
  }
  return (
    <a class="aa-tm-tile aa-tm-link" style={style} title={words} href={browseRoute({ uri: tile.target, deep })}>
      {label}
    </a>
  );
}

function SpaceMap({ tiles, deep }: { tiles: Tile[]; deep: boolean }) {
  const [only] = tiles;
  if (!only) return <p class="aa-quiet">No files here take any space.</p>;
  if (tiles.length === 1) return <p>{`All of it, ${humanSize(only.value)}, is ${only.label}.`}</p>;
  return (
    <div class="aa-tm" style={{ aspectRatio: String(MAP_ASPECT) }}>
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
    <section class="aa-fp-part">
      <h3>{heading}</h3>
      <SpaceMap tiles={tiles} deep={listing.deep} />
      {listing.deep ? null : (
        <p class="aa-quiet">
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
    <p class="aa-fp-names">
      <span>{title}</span> {shown.map(nameOf).join(", ")}
      {keys.length > shown.length ? ` and ${(keys.length - shown.length).toLocaleString("en-US")} more` : ""}
    </p>
  );
}

function SinceLastVisit({ changes, listing }: { changes: Changes | null | undefined; listing: Listing }) {
  let body = <p class="aa-quiet">Waiting for the whole folder to be listed…</p>;
  if (listing.stopped) body = <p class="aa-quiet">Too much is listed here to compare visits; List more goes on.</p>;
  else if (changes === null) {
    body = <p class="aa-quiet">The first visit here in this browser: the next one says what changed.</p>;
  } else if (changes && !hasChanges(changes)) {
    body = <p>{`Nothing changed since ${changedAgo(new Date(changes.since).toISOString())}.`}</p>;
  } else if (changes) {
    const counts = `${changes.added.length} new, ${changes.removed.length} gone, ${changes.changed.length} changed`;
    body = (
      <>
        <p class="aa-fp-changed">{`Since ${changedAgo(new Date(changes.since).toISOString())}: ${counts}, ${grownWords(changes.grown)}.`}</p>
        <ChangeList title="New:" keys={changes.added} />
        <ChangeList title="Changed:" keys={changes.changed} />
        <ChangeList title="Gone:" keys={changes.removed} />
      </>
    );
  }
  return (
    <section class="aa-fp-part">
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
  const [newest, oldest] = newestAndOldest(listing.entries);
  if (!newest) return null;
  return (
    <section class="aa-fp-part">
      <h3>When its files changed</h3>
      <p>{`The newest ${changedAgo(newest)}, the oldest ${changedAgo(oldest)}.`}</p>
    </section>
  );
}

/** The folder's panel. */
export function FolderPanel({ listing, bucket, prefix, changes }: PanelProps) {
  const name = prefix ? prefix.replace(/\/$/, "").split("/").at(-1) : bucket;
  return (
    <aside class="aa-s3-panel aa-fp" aria-label={`The folder ${name}`}>
      <div class="aa-s3-panel-head">
        <FileIcon kind={prefix ? "folder" : "bucket"} size={24} />
        <div class="aa-s3-panel-name">
          <p>{prefix ? `${name}/` : name}</p>
          <p class="aa-quiet">{listing.deep ? "Everything below it" : "This level"}</p>
        </div>
      </div>
      <FolderZip uri={`s3://${bucket}/${prefix}`} name={name ?? bucket} />
      <Space listing={listing} bucket={bucket} prefix={prefix} />
      <SinceLastVisit changes={changes} listing={listing} />
      <Dates listing={listing} />
      <p class="aa-fp-more">
        <a href={routeFor("s3", "summary", { uri: listing.uri, run: "1" })}>The full report of what takes the space</a>
        {" reads every file below it, with storage classes, ages and what they cost."}
      </p>
    </aside>
  );
}

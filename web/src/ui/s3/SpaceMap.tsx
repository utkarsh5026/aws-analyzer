/** What takes the space, as tiles sized by their share: a click on a folder's tile opens it. */

import { humanSize } from "../../lib/progress";
import type { Tile } from "../../lib/treemap";
import { QUIET } from "../look";

const TM_NAME = "aa-tm-name tw:overflow-hidden tw:font-mono tw:font-semibold tw:text-ellipsis tw:whitespace-nowrap";
const TM_TILE = [
  "aa-tm-tile tw:absolute tw:flex tw:flex-col tw:justify-end tw:gap-[1px] tw:py-1.5 tw:px-[7px]",
  "tw:overflow-hidden tw:border-2 tw:border-paper tw:rounded-md tw:bg-accent-soft tw:text-ink",
  "tw:no-underline tw:text-[.74rem] tw:leading-[1.25]",
  "tw:[&:nth-child(3n_+_2)]:[background:color-mix(in_srgb,var(--ft-table)_16%,var(--surface))]",
  "tw:[&:is(html_*):nth-child(3n)]:[background:color-mix(in_srgb,var(--ft-data)_16%,var(--surface))]",
].join(" ");

const PERCENT = 100;
const LABELLED_SHARE = 0.04;

interface MapProps {
  tiles: Tile[];
  aspect: number;
  /** Where a tile's target opens. */
  hrefOf: (target: string) => string;
}

function percent(share: number): string {
  return share < 0.01 ? "<1%" : `${Math.round(share * PERCENT)}%`;
}

function TileBox({ tile, hrefOf }: { tile: Tile; hrefOf: (target: string) => string }) {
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
      href={hrefOf(tile.target)}
    >
      {label}
    </a>
  );
}

/** Tiles in a box `aspect` times as wide as it is high; only the ones that fit their name say it, the rest on hover. */
export function SpaceMap({ tiles, aspect, hrefOf }: MapProps) {
  const [only] = tiles;
  if (!only) return <p class={QUIET}>No files here take any space.</p>;
  if (tiles.length === 1) return <p>{`All of it, ${humanSize(only.value)}, is ${only.label}.`}</p>;
  return (
    <div
      class="aa-tm tw:relative tw:w-full tw:overflow-hidden tw:rounded-lg tw:bg-paper-2"
      style={{ aspectRatio: String(aspect) }}
    >
      {tiles.map((tile) => (
        <TileBox key={tile.label} tile={tile} hrefOf={hrefOf} />
      ))}
    </div>
  );
}

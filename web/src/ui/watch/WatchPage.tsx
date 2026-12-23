/**
 * The wall (#/watch): everything watched, all at once. One sentence says whether anything needs attention; what does
 * takes the width of the page, first, with what's wrong in big words and the button that leads to the cause; the rest
 * are small tiles. The server reads them together, so it stays current by itself and says what that costs.
 */

import { Eye, Plus, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { TileChart as Chart, Tile, Wall } from "../../api/watch";
import { readAgo } from "../../lib/ago";
import { costWords, headline, orderedTiles } from "../../lib/watch";
import { catalog } from "../../state";
import { unwatch, wall, wallError } from "../../watch";
import { Icon } from "../Icon";
import { GHOST, LOADING, RISE, RUN } from "../look";
import { useFlip } from "../motion";
import { Nothing, Trouble } from "../nim/Said";
import { AddDialog } from "./AddDialog";
import { TileChart } from "./TileChart";
import { StateDot } from "./WatchMarks";

const CLOCK_MS = 5000;

const FEWEST_MINUTES = 10;
const PAGE = "aa-watch-page tw:[:where(&)_button]:[font-family:inherit]";
const HEAD = [
  "aa-watch-head tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2 tw:mb-5 tw:[&_h1]:m-0",
  "tw:[&_h1]:text-[1.55rem] tw:[&_h1]:font-semibold tw:[&_h1]:[letter-spacing:-.01em]",
  "tw:[&.aa-bad_h1]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-muted tw:[&_p]:text-[.85rem]",
].join(" ");
const GRID = [
  "aa-watch-grid tw:relative tw:grid tw:grid-cols-[repeat(auto-fill,minmax(310px,1fr))] tw:gap-3.5 tw:m-0 tw:p-0 tw:list-none",
].join(" ");
const TILE = [
  "aa-watch-tile tw:relative tw:flex tw:flex-col tw:gap-2 tw:min-w-0 tw:py-3.5 tw:px-4 tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:[&.aa-is-bad]:col-span-full tw:[&.aa-is-bad]:grid tw:[&.aa-is-bad]:gap-x-8",
  "tw:[&.aa-is-bad]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:[&.aa-is-bad]:py-5 tw:[&.aa-is-bad]:px-5.5",
  "tw:[&.aa-is-bad]:[border-color:var(--bad)] tw:[&.aa-is-bad]:items-center",
  "tw:[&.aa-is-bad]:[background:linear-gradient(90deg,var(--bad-soft),var(--surface)_62%)]",
].join(" ");
const WHO = [
  "aa-watch-who tw:flex tw:items-center tw:gap-2.5 tw:min-w-0 tw:pr-7 tw:[&_img]:rounded-sm tw:[&_img]:flex-none",
  "tw:[&_a]:font-mono tw:[&_a]:font-semibold tw:[&_a]:text-[.92rem] tw:[&_a]:text-ink tw:[&_a]:no-underline",
  "tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis tw:[&_a]:whitespace-nowrap tw:[&_a:hover]:text-accent",
  "tw:[&_a:hover]:underline",
].join(" ");
const SAYS = [
  "aa-watch-says tw:m-0 tw:flex tw:items-center tw:gap-2 tw:font-semibold tw:text-[1rem] tw:[.aa-is-ok_&]:text-ok",
  "tw:[.aa-is-warn_&]:text-warn tw:[.aa-is-bad_&]:text-bad tw:[.aa-is-bad_&]:text-[1.35rem]",
  "tw:[.aa-is-bad_&]:leading-[1.25] tw:[.aa-is-reading_&]:text-muted tw:[.aa-is-quiet_&]:text-muted",
  "tw:[.aa-is-unread_&]:text-warn",
].join(" ");
const MORE = [
  "aa-watch-more tw:m-0 tw:text-muted tw:text-[.85rem] tw:leading-[1.5] tw:[overflow-wrap:anywhere]",
  "tw:[.aa-is-bad_&]:text-ink tw:[.aa-is-bad_&]:text-[.92rem]",
].join(" ");
const DROP = [
  "aa-watch-drop tw:absolute tw:top-2.5 tw:right-2.5 tw:grid tw:[place-items:center] tw:w-6.5 tw:h-6.5 tw:p-0",
  "tw:border-0 tw:rounded-md tw:bg-transparent tw:text-muted tw:cursor-pointer tw:opacity-55 tw:hover:opacity-100",
  "tw:hover:bg-paper-2 tw:hover:text-ink tw:focus-visible:opacity-100",
].join(" ");

/** Draws the page again every few seconds, so "Updated 5s ago" keeps counting. */
function useClock() {
  const [, setNow] = useState(0);
  useEffect(() => {
    const ticking = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(ticking);
  }, []);
}

function Links({ tile }: { tile: Tile }) {
  const isBad = tile.reading.state === "bad";
  if (!isBad && tile.reading.state !== "warn") return null;
  return (
    <p class="aa-watch-links tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:m-0 tw:mt-1.5">
      {tile.reading.links.map((link, place) => (
        <a key={link.label} class={isBad && !place ? `${RUN} tw:no-underline` : GHOST} href={link.href}>
          {link.label}
        </a>
      ))}
    </p>
  );
}

/** Whether a chart knows enough minutes to have a shape: fewer draw a stub at its end. */
function hasShape(chart: Chart): boolean {
  return chart.values.filter((value) => value !== null).length >= FEWEST_MINUTES;
}

function TileCard({ tile }: { tile: Tile }) {
  const { reading } = tile;
  const service = catalog.value?.services.find((each) => each.key === tile.service);
  const isElsewhere = tile.region && tile.region !== catalog.value?.region;
  return (
    <li class={`${TILE} aa-is-${reading.state} ${RISE}`} data-tile={tile.id}>
      <div class="tw:flex tw:flex-col tw:gap-1.5 tw:min-w-0">
        <div class={WHO}>
          {service ? <img src={`static/icons/${service.icon}.svg`} alt={tile.title} width={20} height={20} /> : null}
          <a href={tile.href} title={`Open ${tile.shown}`}>
            {tile.shown}
          </a>
          {isElsewhere ? <span class="tw:text-muted tw:text-[.75rem] tw:flex-none">{tile.region}</span> : null}
        </div>
        <p class={SAYS}>
          {reading.state === "bad" ? null : <StateDot state={reading.state} />}
          {reading.says}
        </p>
        {reading.more ? <p class={MORE}>{reading.more}</p> : null}
        {reading.state === "bad" && tile.since ? (
          <p class="aa-watch-since tw:m-0 tw:text-muted tw:text-[.8rem]">{`Noticed ${readAgo(tile.since)}`}</p>
        ) : null}
        <Links tile={tile} />
      </div>
      {reading.chart && hasShape(reading.chart) ? (
        <div class="tw:mt-auto tw:min-w-0">
          <TileChart chart={reading.chart} />
        </div>
      ) : null}
      <button type="button" class={DROP} aria-label={`Stop watching ${tile.shown}`} onClick={() => unwatch(tile.id)}>
        <Icon of={X} alone size={14} />
      </button>
    </li>
  );
}

function Empty({ now, onAdd }: { now: Wall; onAdd: () => void }) {
  const what = now.kinds.map((kind) => `${kind.title}s`).join(" and ");
  return (
    <Nothing>
      <h1 class="tw:m-0 tw:mb-1.5 tw:text-[1.4rem] tw:font-semibold">Keep an eye on what matters</h1>
      <p class="tw:m-0 tw:mb-4 tw:text-muted tw:max-w-[46ch]">
        {`Pick a few ${what}. This page keeps them current, and tells you on any page when one needs attention.`}
      </p>
      <button type="button" class={RUN} onClick={onAdd}>
        <Icon of={Plus} />
        Watch something
      </button>
      <p class="tw:m-0 tw:mt-3 tw:text-muted tw:text-[.82rem]">
        Or press <kbd>W</kbd> on any of them, on its page or in a list.
      </p>
    </Nothing>
  );
}

function Head({ now, onAdd }: { now: Wall; onAdd: () => void }) {
  const isBad = now.tiles.some((tile) => tile.reading.state === "bad");
  const updated = now.read_at ? `Updated ${readAgo(now.read_at)}` : "Reading now";
  return (
    <header class={`${HEAD}${isBad ? " aa-bad" : ""}`}>
      <div class="tw:flex-1 tw:min-w-[260px]">
        <h1 aria-live="polite">{headline(now)}</h1>
        <p title="CloudWatch charges for each number read. Reading stops after 12 hours without this page open.">
          {`${updated} · reading CloudWatch costs ${costWords(now)}`}
        </p>
      </div>
      <button type="button" class={GHOST} onClick={onAdd} disabled={now.tiles.length >= now.most}>
        <Icon of={Eye} />
        Watch something
      </button>
    </header>
  );
}

/** The wall. */
export function WatchPage() {
  useClock();
  const [isAdding, setAdding] = useState(false);
  const now = wall.value;
  const tiles = orderedTiles(now?.tiles ?? []);
  const grid = useFlip<HTMLUListElement>(tiles.map((tile) => tile.id).join(" "), ".aa-watch-tile");
  if (!now) {
    return wallError.value ? (
      <Trouble>{`Couldn't read the wall: ${wallError.value}`}</Trouble>
    ) : (
      <p class={LOADING}>Opening the wall…</p>
    );
  }
  const add = () => setAdding(true);
  return (
    <div class={PAGE}>
      {tiles.length ? <Head now={now} onAdd={add} /> : <Empty now={now} onAdd={add} />}
      {wallError.value ? <Trouble>{`The server stopped answering: ${wallError.value}`}</Trouble> : null}
      {now.problem && tiles.length ? (
        <Trouble>{`CloudWatch couldn't be read, so these may be out of date. ${now.problem}`}</Trouble>
      ) : null}
      <ul ref={grid} class={GRID} aria-label="Watched">
        {tiles.map((tile) => (
          <TileCard key={tile.id} tile={tile} />
        ))}
      </ul>
      {isAdding ? <AddDialog onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

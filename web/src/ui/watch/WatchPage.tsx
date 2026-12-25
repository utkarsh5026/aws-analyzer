/**
 * The wall (#/watch): everything watched, on one clock. One sentence says whether anything needs attention, the next
 * what went first; then a lane per thing over the same hour, what's failing first and bigger, and under them the lines
 * they're all writing. Pointing at a minute shows it in every lane; a click shows what was written in it. The server
 * reads the things together, so the page stays current by itself and says what that costs.
 */

import { Eye, Plus } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Tile, Wall } from "../../api/watch";
import { readAgo } from "../../lib/ago";
import { costWords, headline, minuteOf, momentOf, orderedTiles } from "../../lib/watch";
import { namesInWords } from "../../lib/watchSets";
import { wall, wallError } from "../../watch";
import { Icon } from "../Icon";
import { GHOST, LOADING, RUN } from "../look";
import { useFlip } from "../motion";
import { Nothing, Trouble } from "../nim/Said";
import { AddDialog } from "./AddDialog";
import { Clock } from "./Clock";
import { Lane } from "./Lane";
import type { Pointing } from "./Plot";
import { SetsMenu, SetsToOpen } from "./SetsMenu";
import { WatchedLines } from "./WatchedLines";

const CLOCK_MS = 5000;

const PAGE = "aa-watch-page tw:[:where(&)_button]:[font-family:inherit]";
const HEAD = [
  "aa-watch-head tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2 tw:mb-5 tw:[&_h1]:m-0",
  "tw:[&_h1]:text-[1.55rem] tw:[&_h1]:font-semibold tw:[&_h1]:[letter-spacing:-.01em]",
  "tw:[&.aa-bad_h1]:text-bad tw:[&_p]:m-0 tw:[&_p]:text-muted tw:[&_p]:text-[.85rem]",
].join(" ");
const LANES = "aa-watch-grid tw:relative tw:m-0 tw:p-0 tw:list-none";
const BOARD = "tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden";

/** Draws the page again every few seconds, so "Updated 5s ago" keeps counting. */
function useClock() {
  const [, setNow] = useState(0);
  useEffect(() => {
    const ticking = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(ticking);
  }, []);
}

function Empty({ now, onAdd }: { now: Wall; onAdd: () => void }) {
  const what = namesInWords(now.kinds.map((kind) => `${kind.title}s`));
  return (
    <Nothing>
      <h1 class="tw:m-0 tw:mb-1.5 tw:text-[1.4rem] tw:font-semibold">Keep an eye on what matters</h1>
      <p class="tw:m-0 tw:mb-4 tw:text-muted tw:max-w-[46ch]">
        {`Pick a few ${what}. This page keeps them current, and tells you on any page when one needs attention.`}
      </p>
      <SetsToOpen />
      <button type="button" class={now.sets.length ? GHOST : RUN} onClick={onAdd}>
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
        {now.story.lead ? (
          <p class="aa-watch-story tw:mt-1! tw:text-ink! tw:text-[1rem]!">
            <strong class="tw:font-semibold">{now.story.lead}</strong>
            {now.story.rest}
          </p>
        ) : null}
        <p
          class="tw:mt-0.5!"
          title="CloudWatch charges for each number read. Reading stops after 12 hours without this page open."
        >
          {`${updated} · reading CloudWatch costs ${costWords(now)}`}
        </p>
      </div>
      <SetsMenu />
      <button type="button" class={GHOST} onClick={onAdd} disabled={now.tiles.length >= now.most}>
        <Icon of={Eye} />
        Watch something
      </button>
    </header>
  );
}

/** The lanes under their clock, and the lines written, which share the minute pointed at and the one picked. */
function Board({ tiles, clock }: { tiles: Tile[]; clock: string }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const lanes = useFlip<HTMLUListElement>(tiles.map((tile) => tile.id).join(" "), ".aa-watch-tile");
  const minute = pointed ?? (picked ? minuteOf(clock, picked) : null);
  const pick = (wanted: number) => setPicked(momentOf(clock, wanted));
  const toggle = (wanted: number) => {
    const moment = momentOf(clock, wanted);
    setPicked(moment === picked ? null : moment);
  };
  const pointing: Pointing = { minute, onPoint: setPointed, onPick: toggle };
  return (
    <>
      <div class={BOARD}>
        <Clock clock={clock} minute={minute} onPick={pick} />
        <ul ref={lanes} class={LANES} aria-label="Watched">
          {tiles.map((tile) => (
            <Lane key={tile.id} tile={tile} clock={clock} pointing={pointing} />
          ))}
        </ul>
      </div>
      <WatchedLines
        tiles={tiles}
        picked={picked}
        onLive={() => setPicked(null)}
        onPoint={(moment) => setPointed(moment ? minuteOf(clock, moment) : null)}
      />
    </>
  );
}

/** The wall. */
export function WatchPage() {
  useClock();
  const [isAdding, setAdding] = useState(false);
  const now = wall.value;
  const tiles = orderedTiles(now?.tiles ?? []);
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
      {tiles.length && now.clock ? <Board tiles={tiles} clock={now.clock} /> : null}
      {isAdding ? <AddDialog onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

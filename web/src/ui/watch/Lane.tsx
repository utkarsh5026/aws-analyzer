/**
 * One watched thing on the wall's clock: who it is and what its numbers mean on the left, its hour in the middle with
 * what happened to it marked, and the minute pointed at on the right. What's failing is bigger, with its cause and
 * the buttons that lead to it. It unfolds to every number read about it, on the same clock.
 */

import { BellRing, ChevronRight, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Tile, TileMark, TileNumber } from "../../api/watch";
import { amountWords, beganWords, clockAt, countedWords, minuteOf } from "../../lib/watch";
import { catalog } from "../../state";
import { unwatch } from "../../watch";
import { Icon } from "../Icon";
import { GHOST, RISE } from "../look";
import { LANE_COLUMNS } from "./look";
import { type Drawn, Plot, type Pointing, shareOf } from "./Plot";
import { canTell, TellChoices, Waits } from "./TellMe";
import { StateDot } from "./WatchMarks";

const LABEL_FLIPS_AT = 15;
const LANE = `aa-watch-tile tw:group tw:relative tw:border-t tw:border-t-line ${RISE}`;
const FACE = [
  `aa-watch-face ${LANE_COLUMNS} tw:min-h-[68px]`,
  "tw:[.aa-is-bad_>_&]:[background:linear-gradient(90deg,var(--bad-soft),var(--surface)_55%)]",
].join(" ");
const NAME = [
  "aa-watch-who tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:[&_img]:rounded-sm tw:[&_img]:flex-none",
  "tw:[&_a]:font-mono tw:[&_a]:font-semibold tw:[&_a]:text-[.88rem] tw:[&_a]:text-ink tw:[&_a]:no-underline",
  "tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis tw:[&_a]:whitespace-nowrap tw:[&_a:hover]:text-accent",
  "tw:[&_a:hover]:underline",
].join(" ");
const SAYS = [
  "aa-watch-says tw:m-0 tw:flex tw:items-center tw:gap-2 tw:font-semibold tw:text-[.9rem] tw:[.aa-is-ok_&]:text-ok",
  "tw:[.aa-is-warn_&]:text-warn tw:[.aa-is-unread_&]:text-warn tw:[.aa-is-reading_&]:text-muted",
  "tw:[.aa-is-quiet_&]:text-muted tw:[.aa-is-bad_&]:text-bad tw:[.aa-is-bad_&]:text-[1.12rem]",
  "tw:[.aa-is-bad_&]:leading-[1.25]",
].join(" ");
const MORE = [
  "aa-watch-more tw:m-0 tw:text-muted tw:text-[.8rem] tw:leading-[1.45] tw:[overflow-wrap:anywhere]",
  "tw:[.aa-is-bad_&]:text-ink tw:[.aa-is-bad_&]:text-[.85rem]",
].join(" ");
const LEAD = [
  "tw:bg-accent! tw:text-surface! tw:border-accent! tw:font-semibold tw:[&:hover]:text-surface!",
  "tw:[&:hover]:bg-accent-deep!",
].join(" ");
const SMALL_BUTTON = [
  "tw:border-0 tw:p-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-ink",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:rounded-sm",
].join(" ");
const UNFOLD = [
  `aa-watch-unfold ${SMALL_BUTTON} tw:flex-none tw:inline-flex tw:items-center tw:gap-0.5 tw:text-[.75rem]`,
  "tw:whitespace-nowrap tw:[&_svg]:[transition:rotate_.15s_ease] tw:motion-reduce:[&_svg]:[transition:none]",
  "tw:[&[aria-expanded=true]_svg]:[rotate:90deg]",
].join(" ");
const DROP = [
  `aa-watch-drop ${SMALL_BUTTON} tw:absolute tw:top-2 tw:right-2 tw:grid tw:[place-items:center] tw:w-6 tw:h-6`,
  "tw:opacity-0 tw:group-hover:opacity-100 tw:focus-visible:opacity-100 tw:hover:bg-paper-2",
].join(" ");
const VALUE = [
  "aa-watch-value tw:py-2.5 tw:pl-3 tw:pr-8 tw:text-muted tw:text-[.76rem] tw:leading-[1.4]",
  "tw:[&_strong]:block tw:[&_strong]:text-ink tw:[&_strong]:font-semibold tw:[&_strong]:text-[.92rem]",
].join(" ");
const FLAG = [
  "aa-watch-flag tw:absolute tw:inset-y-0 tw:border-l-[1.5px] tw:border-l-accent tw:border-dashed tw:border-y-0",
  "tw:border-r-0 tw:pointer-events-none tw:[&.aa-started]:border-l-bad tw:[&.aa-recovered]:border-l-ok",
  "tw:[&_span]:absolute tw:[&_span]:top-1 tw:[&_span]:left-1 tw:[&_span]:whitespace-nowrap",
  "tw:[&_span]:text-[.7rem] tw:[&_span]:leading-[1.5] tw:[&_span]:px-1.5 tw:[&_span]:rounded",
  "tw:[&_span]:bg-surface tw:[&_span]:border tw:[&_span]:border-line tw:[&_span]:text-accent",
  "tw:[&.aa-started_span]:text-bad tw:[&.aa-recovered_span]:text-ok tw:[&.aa-late_span]:left-auto",
  "tw:[&.aa-late_span]:right-1.5",
].join(" ");
const NUMBER = [
  `aa-watch-number ${LANE_COLUMNS} tw:min-h-9 tw:border-t tw:border-t-line tw:border-dashed tw:border-x-0`,
  "tw:border-b-0 tw:bg-paper tw:items-stretch",
].join(" ");

const MARK_WORDS = { changed: "changed", started: "noticed failing", recovered: "recovered" };

/** Each kind of thing that happened, once: its newest, so flags don't pile up on something that comes and goes. */
function newestOfEach(marks: TileMark[]): TileMark[] {
  return [...new Map(marks.map((mark) => [mark.what, mark])).values()];
}

function Flag({ mark, clock, row }: { mark: TileMark; clock: string; row: number }) {
  const minute = minuteOf(clock, mark.at);
  if (minute === null) return null;
  const isLate = minute > LABEL_FLIPS_AT;
  return (
    <span class={`${FLAG} aa-${mark.what}${isLate ? " aa-late" : ""}`} style={{ left: shareOf(minute) }}>
      <span style={{ "margin-top": `${row * 21}px` }}>{`${MARK_WORDS[mark.what]} ${clockAt(mark.at)}`}</span>
    </span>
  );
}

function Links({ tile }: { tile: Tile }) {
  const isBad = tile.reading.state === "bad";
  if (!isBad && tile.reading.state !== "warn") return null;
  return (
    <p class="aa-watch-links tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:m-0 tw:mt-1.5">
      {tile.reading.links.map((link, place) => (
        <a key={link.label} class={`${GHOST}${isBad && !place ? ` ${LEAD}` : ""}`} href={link.href}>
          {link.label}
        </a>
      ))}
    </p>
  );
}

function Who({ tile, isOpen, onOpen }: { tile: Tile; isOpen: boolean; onOpen: () => void }) {
  const [isAsking, setAsking] = useState(false);
  const { reading } = tile;
  const service = catalog.value?.services.find((each) => each.key === tile.service);
  const isElsewhere = tile.region && tile.region !== catalog.value?.region;
  const more = [reading.more, beganWords(tile)].filter(Boolean).join(" · ");
  return (
    <div class="tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0 tw:py-2.5 tw:px-3.5">
      <div class={NAME}>
        {service ? <img src={`static/icons/${service.icon}.svg`} alt={tile.title} width={18} height={18} /> : null}
        <a href={tile.href} title={`Open ${tile.shown}`}>
          {tile.shown}
        </a>
        {isElsewhere ? <span class="tw:text-muted tw:text-[.75rem] tw:flex-none">{tile.region}</span> : null}
        {tile.numbers.length ? (
          <button type="button" class={UNFOLD} aria-expanded={isOpen} onClick={onOpen}>
            <Icon of={ChevronRight} size={13} />
            All its numbers
          </button>
        ) : null}
        {canTell(tile) ? (
          <button
            type="button"
            class={`aa-watch-ask ${SMALL_BUTTON} tw:flex-none tw:inline-flex`}
            aria-expanded={isAsking}
            aria-label={`Tell me when… (${tile.shown})`}
            title="Tell me when…"
            onClick={() => setAsking(!isAsking)}
          >
            <Icon of={BellRing} alone size={14} />
          </button>
        ) : null}
      </div>
      <p class={SAYS}>
        {reading.state === "bad" ? null : <StateDot state={reading.state} />}
        {reading.says}
      </p>
      {more ? <p class={MORE}>{more}</p> : null}
      <Links tile={tile} />
      <Waits tile={tile} />
      {isAsking ? <TellChoices tile={tile} onPicked={() => setAsking(false)} /> : null}
    </div>
  );
}

const NOTHING_DRAWN: Drawn = { shape: "bars", values: [], bad: [] };

function Value({ tile, minute }: { tile: Tile; minute: number | null }) {
  const { chart } = tile.reading;
  if (!chart) return <div class={VALUE} />;
  const value = minute === null ? null : chart.values[minute];
  const bad = minute === null ? 0 : (chart.bad[minute] ?? 0);
  return (
    <div class={VALUE}>
      {minute === null ? null : (
        <strong>
          {value === null || value === undefined ? "–" : amountWords(value, "")}
          {bad ? <span class="tw:text-bad">{` ${amountWords(bad, "")} failed`}</span> : null}
        </strong>
      )}
      {countedWords(chart)}
    </div>
  );
}

function hasTrouble(number: TileNumber): boolean {
  return number.is_trouble && number.values.some((value) => value);
}

function drawnNumber(number: TileNumber): Drawn {
  if (!number.is_trouble) return { shape: "line", values: number.values, bad: [] };
  return { shape: "bars", values: number.values, bad: number.values.map((value) => value ?? 0) };
}

function NumberLane({ number, pointing }: { number: TileNumber; pointing: Pointing }) {
  const known = number.values.filter((value): value is number => value !== null);
  const value = pointing.minute === null ? null : (number.values[pointing.minute] ?? null);
  const most = known.length ? `most ${amountWords(Math.max(...known), number.unit)}` : "nothing";
  return (
    <div class={NUMBER}>
      <p
        class={`tw:m-0 tw:py-2 tw:pr-3.5 tw:pl-10 tw:text-[.82rem] ${hasTrouble(number) ? "tw:text-bad" : "tw:text-muted"}`}
      >
        {number.label}
      </p>
      <Plot drawn={drawnNumber(number)} label={number.label} pointing={pointing} />
      <div class={`${VALUE} tw:py-2!`}>
        {pointing.minute === null ? most : <strong>{value === null ? "–" : amountWords(value, number.unit)}</strong>}
      </div>
    </div>
  );
}

interface LaneProps {
  tile: Tile;
  clock: string;
  pointing: Pointing;
}

/** The thing's lane. */
export function Lane({ tile, clock, pointing }: LaneProps) {
  const [isOpen, setOpen] = useState(false);
  const { chart, state } = tile.reading;
  return (
    <li class={`${LANE} aa-is-${state}`} data-tile={tile.id}>
      <div class={FACE}>
        <Who tile={tile} isOpen={isOpen} onOpen={() => setOpen(!isOpen)} />
        <Plot drawn={chart ?? NOTHING_DRAWN} label={chart?.label ?? "nothing read yet"} pointing={pointing}>
          {newestOfEach(tile.marks).map((mark, row) => (
            <Flag key={mark.what} mark={mark} clock={clock} row={row} />
          ))}
        </Plot>
        <Value tile={tile} minute={pointing.minute} />
      </div>
      {isOpen
        ? tile.numbers.map((number) => <NumberLane key={number.label} number={number} pointing={pointing} />)
        : null}
      <button type="button" class={DROP} aria-label={`Stop watching ${tile.shown}`} onClick={() => unwatch(tile.id)}>
        <Icon of={X} alone size={14} />
      </button>
    </li>
  );
}

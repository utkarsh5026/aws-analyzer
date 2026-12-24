/**
 * The folder two levels down as a map: a block per subfolder with its own subfolders inside, sized by bytes, dollars or
 * files, coloured by how old, in which class or of what type they are. Pointing at a tile says what it is in the line
 * above it, pointing at a colour in the legend picks out its tiles, and a click goes down into the folder.
 */

import { useState } from "preact/hooks";
import type { MapPart } from "../../../api/s3space";
import { browseRoute } from "../../../lib/folder";
import { humanSize } from "../../../lib/progress";
import { analyticsRoute } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import {
  type Block,
  blocksOf,
  type InnerTile,
  type Lens,
  legendOf,
  lensOf,
  type Measure,
  placeWords,
  washed,
} from "../../../lib/spaceMap";
import { QUIET } from "../../look";
import { whole } from "../../overview/Parts";
import { useWidth } from "../../useWidth";
import { type Choice, Choices, Panel, Swatch, TOOLS } from "./pieces";

const MAP_HEIGHT = 440;
const NAME_HEIGHT = 24;
const PERCENT = 100;
const WIDE_ENOUGH = 74;
const TALL_ENOUGH = 38;
const NAMED_FROM = 46;

const LENSES: Choice<Lens>[] = [
  { value: "age", label: "Age" },
  { value: "class", label: "Storage class" },
  { value: "type", label: "File type" },
];
const MEASURES: Choice<Measure>[] = [
  { value: "size", label: "Size" },
  { value: "cost", label: "Cost" },
  { value: "files", label: "Files" },
];

const BLOCK = "aa-an-block tw:absolute tw:p-[2px] tw:motion-safe:[transition:left_.5s,top_.5s,width_.5s,height_.5s]";
const BLOCK_NAME = [
  "tw:flex tw:items-baseline tw:gap-1.5 tw:h-[22px] tw:px-1.5 tw:overflow-hidden tw:whitespace-nowrap tw:text-[.76rem]",
  "tw:no-underline tw:[&]:text-ink! tw:[&_b]:font-mono tw:[&_b]:font-semibold tw:[&_b]:overflow-hidden",
  "tw:[&_b]:text-ellipsis tw:[&_small]:text-muted tw:[&_small]:text-[.72rem] tw:hover:[&_b]:text-accent",
].join(" ");
const TILE = [
  "aa-an-tile tw:absolute tw:block tw:overflow-hidden tw:py-1 tw:px-1.5 tw:text-[.74rem] tw:leading-[1.3]",
  "tw:no-underline tw:[&]:text-ink! tw:border tw:border-surface tw:rounded-[5px]",
  "tw:motion-safe:[transition:background-color_.35s,opacity_.2s] tw:[&_b]:block tw:[&_b]:font-mono",
  "tw:[&_b]:font-medium tw:[&_b]:overflow-hidden tw:[&_b]:text-ellipsis tw:[&_b]:whitespace-nowrap",
  "tw:hover:[outline:2px_solid_var(--accent)] tw:hover:[outline-offset:-2px] tw:[&.aa-dim]:opacity-25",
].join(" ");
const LEGEND = [
  "tw:inline-flex tw:border-0 tw:bg-transparent tw:p-0 tw:text-muted tw:text-[.78rem] tw:cursor-default",
  "tw:hover:text-ink tw:focus-visible:text-ink",
].join(" ");

function measured(part: { size: number; cost: number; files: number }, measure: Measure): string {
  if (measure === "cost") return money(part.cost);
  return measure === "size" ? humanSize(part.size) : `${whole(part.files)} files`;
}

function hrefOf(part: MapPart): string {
  return part.inner ? analyticsRoute(part.uri) : browseRoute({ uri: part.uri });
}

interface TileProps {
  block: Block;
  tile: InnerTile;
  width: number;
  lens: Lens;
  measure: Measure;
  isDim: boolean;
  onPoint: (part: MapPart | null) => void;
}

function Tile({ block, tile, width, lens, measure, isDim, onPoint }: TileProps) {
  const { part } = tile;
  const shown = lensOf(part, lens);
  const across = tile.width * block.width * width;
  const down = tile.height * (block.height * MAP_HEIGHT - NAME_HEIGHT);
  const isNamed = across > WIDE_ENOUGH && down > TALL_ENOUGH;
  const name = `${part.outer}${part.inner}` || "files right here";
  const about = `${name}: ${humanSize(part.size)}, ${money(part.cost_month)} a month, ${placeWords(part)}`;
  return (
    <a
      class={`${TILE}${isDim ? " aa-dim" : ""}`}
      href={hrefOf(part)}
      aria-label={about}
      style={{
        left: `${tile.x * PERCENT}%`,
        top: `${tile.y * PERCENT}%`,
        width: `${tile.width * PERCENT}%`,
        height: `${tile.height * PERCENT}%`,
        background: washed(shown.colour, shown.strength),
      }}
      onPointerEnter={() => onPoint(part)}
      onFocus={() => onPoint(part)}
    >
      {isNamed ? (
        <>
          <b>{tile.label}</b>
          <span class="tw:opacity-85">
            {measured({ size: part.size, cost: part.cost_month, files: part.files }, measure)}
          </span>
        </>
      ) : null}
    </a>
  );
}

function Pointed({ part, uri }: { part: MapPart | null; uri: string }) {
  if (!part) return <p class={`${QUIET} tw:my-2`}>Point at a tile to see what's in it, click it to go inside.</p>;
  return (
    <p class={`${QUIET} aa-an-pointed tw:my-2 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap`}>
      <b class="tw:font-mono tw:text-ink">{part.uri.slice(uri.length) || "files right here"}</b>
      {` ${humanSize(part.size)} in ${whole(part.files)} files, ${money(part.cost_month)} a month, ${placeWords(part)}`}
    </p>
  );
}

export function PlaceMap({ uri, parts, others }: { uri: string; parts: MapPart[]; others: number }) {
  const [lens, setLens] = useState<Lens>("age");
  const [measure, setMeasure] = useState<Measure>("size");
  const [pointed, setPointed] = useState<MapPart | null>(null);
  const [only, setOnly] = useState("");
  const [box, width] = useWidth<HTMLDivElement>();
  const blocks = blocksOf(parts, measure, width, MAP_HEIGHT, NAME_HEIGHT);
  return (
    <Panel
      title="Where the space goes"
      note={others ? `the ${parts.length} largest folders, two levels down` : "every folder, two levels down"}
      step={2}
    >
      <div class={TOOLS}>
        <Choices label="Colour by" choices={LENSES} value={lens} onPick={setLens} />
        <Choices label="Size by" choices={MEASURES} value={measure} onPick={setMeasure} />
        <span class="tw:flex tw:flex-wrap tw:gap-x-3.5 tw:gap-y-1 tw:ml-auto">
          {legendOf(parts, lens, measure).map((each) => (
            <button
              key={each.key}
              type="button"
              class={LEGEND}
              onPointerEnter={() => setOnly(each.key)}
              onPointerLeave={() => setOnly("")}
              onFocus={() => setOnly(each.key)}
              onBlur={() => setOnly("")}
            >
              <Swatch colour={washed(each.colour, Math.min(PERCENT, each.strength * 1.5))}>
                {`${each.words} ${Math.round(each.share * PERCENT)}%`}
              </Swatch>
            </button>
          ))}
        </span>
      </div>
      <Pointed part={pointed} uri={uri} />
      <div
        ref={box}
        class="aa-an-map tw:relative tw:rounded-lg tw:bg-paper-2 tw:overflow-hidden"
        style={{ height: `${MAP_HEIGHT}px` }}
        onPointerLeave={() => setPointed(null)}
      >
        {blocks.map((block) => (
          <div
            key={block.outer}
            class={BLOCK}
            style={{
              left: `${block.x * PERCENT}%`,
              top: `${block.y * PERCENT}%`,
              width: `${block.width * PERCENT}%`,
              height: `${block.height * PERCENT}%`,
            }}
          >
            <a
              class={BLOCK_NAME}
              href={block.outer ? analyticsRoute(`${uri}${block.outer}`) : browseRoute({ uri })}
              title={`${block.label}: ${humanSize(block.size)}, ${money(block.cost)} a month`}
            >
              {block.width * width > NAMED_FROM ? <b>{block.label}</b> : null}
              {block.width * width > WIDE_ENOUGH * 2 ? (
                <small>{`${measured(block, measure)} · ${Math.round(block.share * PERCENT)}%`}</small>
              ) : null}
            </a>
            <div class="tw:relative" style={{ height: `calc(100% - ${NAME_HEIGHT - 2}px)` }}>
              {block.tiles.map((tile) => (
                <Tile
                  key={tile.part.uri + tile.label}
                  block={block}
                  tile={tile}
                  width={width}
                  lens={lens}
                  measure={measure}
                  isDim={Boolean(only) && lensOf(tile.part, lens).key !== only}
                  onPoint={setPointed}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

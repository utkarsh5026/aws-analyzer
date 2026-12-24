/**
 * What takes the space below a folder: the answer in a sentence with its next step, one strip of numbers, every
 * subfolder as a tile (a click goes down into it, still in Analytics), what to fix and what that saves, and beside them
 * what it costs by storage class, how old it is, its file types and its biggest files.
 */

import { RotateCw, Square } from "lucide-preact";
import type { SpaceFile, SpacePage, SpacePart } from "../../../api/s3space";
import type { Service } from "../../../api/types";
import type { Action } from "../../../blocks/types";
import { changedAgo, readAgo } from "../../../lib/ago";
import { browseRoute, parentUri } from "../../../lib/folder";
import { pageForCall } from "../../../lib/pages";
import { humanSize } from "../../../lib/progress";
import { classWords } from "../../../lib/ranked";
import { analyticsRoute, FILES_LOOK, RULE_LOOK } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { foldParts, squarify } from "../../../lib/treemap";
import { Icon } from "../../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, SPIN, STATUS } from "../../look";
import { Trouble } from "../../nim/Said";
import {
  COST_BAR,
  COST_ROWS,
  Counted,
  Fixes,
  GROW_RIGHT,
  partColour,
  STRIP,
  Stat,
  type VerdictLink,
  VerdictPanel,
  whole,
} from "../../overview/Parts";
import { Waiting } from "../../scenes/Scene";
import { SpaceMap } from "../SpaceMap";
import { useSpace } from "./useSpace";

const GRID = [
  "aa-an-grid tw:grid tw:grid-cols-[minmax(0,1fr)_330px] tw:gap-4.5 tw:[align-items:start]",
  "tw:[@media(max-width:1100px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const COLUMN = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";
const BARS = [
  "aa-an-bars tw:grid tw:grid-cols-[minmax(0,auto)_minmax(40px,1fr)_auto] tw:gap-x-3 tw:gap-y-1.5 tw:items-center tw:m-0",
  "tw:text-[.84rem] tw:[&_dt]:overflow-hidden tw:[&_dt]:text-ellipsis tw:[&_dt]:whitespace-nowrap",
  "tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:whitespace-nowrap tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&_.aa-an-track]:h-1.5 tw:[&_.aa-an-track]:rounded-full tw:[&_.aa-an-track]:bg-paper-2",
  "tw:[&_.aa-an-track]:overflow-hidden",
].join(" ");
const BAR = `tw:block tw:h-full tw:rounded-full tw:bg-accent tw:opacity-75 ${GROW_RIGHT}`;
const FILES = [
  "aa-an-files tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem] tw:[&_li]:flex tw:[&_li]:justify-between tw:[&_li]:gap-3",
  "tw:[&_li]:py-1 tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis tw:[&_a]:whitespace-nowrap tw:[&_a]:font-mono",
  "tw:[&_a]:text-[.8rem] tw:[&_span]:whitespace-nowrap",
].join(" ");
const NOTE = `${B_NOTE} tw:flex tw:flex-wrap tw:items-center tw:gap-2.5`;

const MAP_ASPECT = 2.3;
const MOST_TILES = 24;
const MOST_TYPES = 7;
const WORTH_MOVING_USD = 1;
const SHORTEST_BAR = 0.02;
const RULE_TO_TRY = { move_after: "90", to: "STANDARD_IA" };
const HERE = "files right here";
const LABEL_OF_COMMAND: Record<string, string> = { what_if: "Try this rule" };

function tilesOf(space: SpacePage) {
  const parts = space.folders.map((part) => ({
    label: part.name || HERE,
    value: part.size,
    target: part.uri || space.uri,
  }));
  return squarify(foldParts(parts, MOST_TILES), MAP_ASPECT);
}

/** A tile opens its folder here; the files right in this folder open as the list. */
function tileHref(space: SpacePage, target: string): string {
  return target === space.uri ? browseRoute({ uri: target }) : analyticsRoute(target);
}

function verdictLinks(space: SpacePage): VerdictLink[] {
  const biggest = { label: "Biggest files", href: analyticsRoute(space.uri, FILES_LOOK), isPrimary: false };
  if (!space.files) return [];
  if (space.cold_saving < WORTH_MOVING_USD) return [biggest];
  const rule = analyticsRoute(space.uri, RULE_LOOK, { ...RULE_TO_TRY, run: "1" });
  return [biggest, { label: "Try the rule", href: rule, isPrimary: true }];
}

function Numbers({ space }: { space: SpacePage }) {
  const now = Date.parse(space.read_at);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Files">
        <dd>
          <Counted value={space.files} format={whole} />
        </dd>
      </Stat>
      <Stat label="Size">
        <dd>
          <Counted value={space.size} format={humanSize} />
        </dd>
      </Stat>
      <Stat label={space.has_own_prices ? "Storage a month, your prices" : "Storage a month, list prices"}>
        <dd>
          <Counted value={space.cost_month} format={money} />
        </dd>
      </Stat>
      <Stat label="In Standard, unchanged 90+ days" tone={space.cold_saving >= WORTH_MOVING_USD ? "warn" : ""}>
        <dd>
          <Counted value={space.cold.size} format={humanSize} />
          <small>{`${whole(space.cold.files)} files`}</small>
        </dd>
      </Stat>
      <Stat label="Newest change">
        <dd title={space.newest?.uri}>{space.newest ? changedAgo(space.newest.modified, now) : "–"}</dd>
      </Stat>
    </dl>
  );
}

function Panel(props: { title: string; note?: string; step: number; children: preact.ComponentChildren }) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": props.step }}>
      <div class={OV_PANEL_HEAD}>
        <h2>{props.title}</h2>
        {props.note ? <span>{props.note}</span> : null}
      </div>
      {props.children}
    </section>
  );
}

function Bars({ parts }: { parts: SpacePart[] }) {
  const largest = Math.max(1, ...parts.map((part) => part.size));
  return (
    <dl class={BARS}>
      {parts.map((part) => [
        <dt key={`${part.name}-name`} title={`${whole(part.files)} files`}>
          {part.name}
        </dt>,
        <dd key={`${part.name}-bar`} class="aa-an-track" aria-hidden="true">
          <i class={BAR} style={{ width: `${Math.max(SHORTEST_BAR, part.size / largest) * 100}%` }} />
        </dd>,
        <dd key={`${part.name}-size`}>{humanSize(part.size)}</dd>,
      ])}
    </dl>
  );
}

function Cost({ space }: { space: SpacePage }) {
  const share = (part: SpacePart) => (part.cost_month ?? 0) / (space.cost_month || 1);
  return (
    <Panel title="What it costs" note={`${money(space.cost_month)} a month`} step={3}>
      <div class={COST_BAR} aria-hidden="true">
        {space.classes.map((part, index) => (
          <i
            key={part.name}
            class={GROW_RIGHT}
            style={{ flexGrow: share(part), flexBasis: 0, background: partColour(index) }}
          />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {space.classes.map((part, index) => [
          <i key={`${part.name}-dot`} style={{ background: partColour(index) }} />,
          <dt key={`${part.name}-name`}>{`${classWords(part.name)}, ${humanSize(part.size)}`}</dt>,
          <dd key={`${part.name}-cost`}>{part.cost_month === null ? "price unknown" : money(part.cost_month)}</dd>,
        ])}
      </dl>
    </Panel>
  );
}

function Biggest({ files }: { files: SpaceFile[] }) {
  return (
    <ul class={FILES}>
      {files.map((file) => (
        <li key={file.uri}>
          <a href={browseRoute({ uri: parentUri(file.uri), file: file.uri })} title={file.uri}>
            {file.name}
          </a>
          <span>{humanSize(file.size)}</span>
        </li>
      ))}
    </ul>
  );
}

function labelFor(action: Action): string {
  return LABEL_OF_COMMAND[action.command ?? ""] ?? "Open it";
}

function SpaceBody({ space, service }: { space: SpacePage; service: Service }) {
  const types = space.types.slice(0, MOST_TYPES).map((part) => ({ ...part, name: part.name || "no extension" }));
  const more = space.other_folders ? `the ${space.folders.length} largest shown` : "click one to go into it";
  return (
    <>
      <VerdictPanel verdict={space.verdict} links={verdictLinks(space)} />
      {space.files ? (
        <>
          <Numbers space={space} />
          <div class={GRID}>
            <div class={COLUMN}>
              <Panel title="Where the space goes" note={more} step={2}>
                <SpaceMap tiles={tilesOf(space)} aspect={MAP_ASPECT} hrefOf={(target) => tileHref(space, target)} />
              </Panel>
              <Fixes
                findings={space.findings}
                passing={space.passing}
                empty="Nothing to fix here."
                pageFor={(action) => pageForCall(service.key, action)}
                labelFor={labelFor}
                offered={new Set(service.commands.map((command) => command.name))}
              />
            </div>
            <div class={COLUMN}>
              <Cost space={space} />
              <Panel title="How old it is" note="since each file last changed" step={4}>
                <Bars parts={space.ages.filter((part) => part.files)} />
              </Panel>
              <Panel title="File types" step={5}>
                <Bars parts={types} />
              </Panel>
              <Panel title="Biggest files" step={6}>
                <Biggest files={space.largest} />
              </Panel>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}

function PartlyRead({ space, onAll }: { space: SpacePage; onAll: () => void }) {
  if (space.is_whole) return null;
  const why = space.is_stopped ? "You stopped it" : "It stopped at its first limit";
  return (
    <p class={`${NOTE} aa-b-warn`} role="status">
      {`${why} after ${whole(space.files)} files: the numbers cover only those, from different parts of the folder.`}
      <button type="button" class={GHOST} onClick={onAll}>
        Read every file
      </button>
    </p>
  );
}

/** What takes the space below `uri`, read when it opens. */
export function SpaceLook({ uri, service }: { uri: string; service: Service }) {
  const { space, error, isReading, isStopping, progress, start, stop } = useSpace(uri);
  const counted = progress.files ? `${whole(progress.files)} files, ${humanSize(progress.size)} so far` : "";
  if (!space && isReading)
    return (
      <div role="status">
        <Waiting service="s3">
          {counted ? `Adding up ${uri}: ${counted}…` : `Adding up every file below ${uri}…`}
        </Waiting>
        <button type="button" class={GHOST} onClick={stop} disabled={isStopping}>
          <Icon of={Square} />
          {isStopping ? "Stopping…" : "Stop, and show what's counted"}
        </button>
      </div>
    );
  return (
    <>
      <p class={`${STATUS} tw:[&]:my-0`} role="status">
        {isReading ? (
          <>
            <span class={SPIN} aria-hidden="true" /> {`Reading it again${counted ? `: ${counted}` : ""}…`}
            <button type="button" class={GHOST} onClick={stop} disabled={isStopping}>
              Stop
            </button>
          </>
        ) : space ? (
          <>
            {`Read ${readAgo(space.read_at)}: names, sizes and dates only.`}
            <button type="button" class={GHOST} onClick={() => start(false)}>
              <Icon of={RotateCw} />
              Read again
            </button>
          </>
        ) : null}
      </p>
      {error ? <Trouble>{`Couldn't add up ${uri}: ${error}`}</Trouble> : null}
      {space ? (
        <>
          <PartlyRead space={space} onAll={() => start(true)} />
          <SpaceBody key={space.read_at} space={space} service={service} />
        </>
      ) : null}
    </>
  );
}

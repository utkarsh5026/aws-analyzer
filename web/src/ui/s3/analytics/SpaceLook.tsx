/**
 * What takes the space below a folder: the answer in a sentence with its next step, one strip of numbers, the folder two
 * levels down as a map to colour by age, class or type (PlaceMap.tsx), what to fix and what that saves, and beside it
 * what each storage class costs, when the bytes were written and the file types.
 */

import type { SpacePage, SpacePart } from "../../../api/s3space";
import type { Service } from "../../../api/types";
import type { Action } from "../../../blocks/types";
import { changedAgo } from "../../../lib/ago";
import { asksOf } from "../../../lib/nimAnswers";
import { pageForCall } from "../../../lib/pages";
import { humanSize } from "../../../lib/progress";
import { classWords } from "../../../lib/ranked";
import { analyticsRoute, FILES_LOOK, RULE_LOOK } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { monthsFilled } from "../../../lib/spaceMap";
import { OV_ENTER } from "../../look";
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
import { LookFrame } from "./LookFrame";
import { LISTED_ONLY, PartlyRead, STOP_LABEL } from "./PartlyRead";
import { PlaceMap } from "./PlaceMap";
import { COLUMN, GRID, Panel } from "./pieces";
import { useSpace } from "./useLook";

const BARS = [
  "aa-an-bars tw:grid tw:grid-cols-[minmax(0,auto)_minmax(40px,1fr)_auto] tw:gap-x-3 tw:gap-y-1.5 tw:items-center tw:m-0",
  "tw:text-[.84rem] tw:[&_dt]:overflow-hidden tw:[&_dt]:text-ellipsis tw:[&_dt]:whitespace-nowrap",
  "tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:whitespace-nowrap tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&_.aa-an-track]:h-1.5 tw:[&_.aa-an-track]:rounded-full tw:[&_.aa-an-track]:bg-paper-2",
  "tw:[&_.aa-an-track]:overflow-hidden",
].join(" ");
const BAR = `tw:block tw:h-full tw:rounded-full tw:bg-accent tw:opacity-75 ${GROW_RIGHT}`;
const MONTH = [
  "tw:block tw:flex-1 tw:min-w-px tw:rounded-t-[2px] tw:bg-accent tw:opacity-70 tw:hover:opacity-100",
  "tw:[transform-origin:bottom] tw:motion-safe:[animation:aa-grow-up_.8s_cubic-bezier(.2,.7,.2,1)_.3s_both]",
].join(" ");

const MOST_TYPES = 7;
const WORTH_MOVING_USD = 1;
const SHORTEST_BAR = 0.02;
const RULE_TO_TRY = { move_after: "90", to: "STANDARD_IA" };
const LABEL_OF_COMMAND: Record<string, string> = { what_if: "Try this rule" };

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

function labelFor(action: Action): string {
  return LABEL_OF_COMMAND[action.command ?? ""] ?? "Open it";
}

const MOST_MONTHS = 36;
const MONTHS_HEIGHT = 92;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthWords(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5)) - 1] ?? ""} ${month.slice(0, 4)}`;
}

/** When the bytes here were last written, a bar a month: whether it still grows, and since when. */
function Months({ space }: { space: SpacePage }) {
  const months = monthsFilled(space.landscape.months, MOST_MONTHS);
  const largest = Math.max(1, ...months.map((each) => each.size));
  const [first] = months;
  const last = months.at(-1);
  if (!first || !last || months.length < 2) return null;
  return (
    <Panel title="When it was written" note="bytes by month last changed" step={4}>
      <div
        class="tw:flex tw:items-end tw:gap-px"
        style={{ height: `${MONTHS_HEIGHT}px` }}
        role="img"
        aria-label="Bytes by month"
      >
        {months.map((each) => (
          <i
            key={each.month}
            class={MONTH}
            title={`${monthWords(each.month)}: ${humanSize(each.size)}, ${whole(each.files)} files`}
            style={{ height: `${each.size ? Math.max(2, (each.size / largest) * 100) : 0}%` }}
          />
        ))}
      </div>
      <p class="tw:flex tw:justify-between tw:m-0 tw:mt-1 tw:text-[.74rem] tw:text-muted">
        <span>{monthWords(first.month)}</span>
        <span>{monthWords(last.month)}</span>
      </p>
    </Panel>
  );
}

function SpaceBody({ space, service }: { space: SpacePage; service: Service }) {
  const types = space.types.slice(0, MOST_TYPES).map((part) => ({ ...part, name: part.name || "no extension" }));
  if (!space.files) return <VerdictPanel verdict={space.verdict} findings={space.findings} links={[]} />;
  return (
    <>
      <VerdictPanel
        verdict={space.verdict}
        asks={asksOf(space.answers)}
        findings={space.findings}
        links={verdictLinks(space)}
      />
      <Numbers space={space} />
      <PlaceMap uri={space.uri} parts={space.landscape.places} others={space.landscape.other_places} />
      <div class={GRID}>
        <Fixes
          findings={space.findings}
          passing={space.passing}
          empty="Nothing to fix here."
          pageFor={(action) => pageForCall(service.key, action)}
          labelFor={labelFor}
          offered={new Set(service.commands.map((command) => command.name))}
        />
        <div class={COLUMN}>
          <Cost space={space} />
          <Months space={space} />
          <Panel title="File types" step={5}>
            <Bars parts={types} />
          </Panel>
        </div>
      </div>
    </>
  );
}

/** What takes the space below `uri`, read when it opens. */
export function SpaceLook({ uri, service }: { uri: string; service: Service }) {
  const read = useSpace(uri);
  return (
    <LookFrame read={read} doing={`Adding up every file below ${uri}`} reads={LISTED_ONLY} stopLabel={STOP_LABEL}>
      {(space) => (
        <>
          <PartlyRead space={space} onAll={() => read.start({ limit: null })} />
          <SpaceBody space={space} service={service} />
        </>
      )}
    </LookFrame>
  );
}

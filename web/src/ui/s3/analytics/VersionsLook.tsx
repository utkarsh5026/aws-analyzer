/**
 * What replaced and deleted files still take: current files against the old versions under them, each file with the most
 * old bytes as a line of its versions through time, and a cut-off to drag that says what a rule keeping the newest few
 * would free, with the command that adds it.
 */

import { useRef, useState } from "preact/hooks";
import type { KeyHistory, LookPage, Versions } from "../../../api/s3looks";
import { AGE_TICKS, agePlace, daysAt, daysWords, stepped } from "../../../lib/ageScale";
import { folderOfKey, nameOfKey } from "../../../lib/copiesLook";
import { browseRoute } from "../../../lib/folder";
import { humanSize } from "../../../lib/progress";
import { money } from "../../../lib/s3Plans";
import {
  type Dot,
  dotsOf,
  type Freed,
  freedBy,
  MOST_KEPT,
  type Retention,
  retentionWords,
} from "../../../lib/versionsLook";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, QUIET } from "../../look";
import { Counted, GROW_RIGHT, STRIP, Stat, VerdictPanel, whole } from "../../overview/Parts";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { Handle, Panel, Swatch, TOOLS } from "./pieces";
import { RuleCommand } from "./RuleLook";
import { useLook } from "./useLook";

const PERCENT = 100;
const LANE = 40;
const NAMES = 270;
const SIZES = 110;
const FIRST_RULE: Retention = { days: 30, keep: 3 };
const MOST_LANES = 14;
/** The line is too narrow for '3 years' beside '5 years'. */
const TICKS = AGE_TICKS.filter((tick) => tick.days !== 1095);
const CURRENT = "var(--ft-table)";
const KEPT = "var(--accent)";
const GOES = "var(--bad)";

const LANES = [
  "aa-an-lanes tw:relative tw:grid tw:items-stretch tw:text-[.84rem]",
  "tw:grid-cols-[270px_minmax(0,1fr)_110px]",
].join(" ");
const LANE_CELL = "tw:border-t tw:border-line tw:h-10 tw:flex tw:items-center tw:min-w-0";
const SENTENCE = [
  "aa-an-keep tw:m-0 tw:text-[1.16rem] tw:leading-[2.2] tw:font-medium tw:[&_input]:h-9 tw:[&_input]:w-20 tw:[&_input]:mx-1",
  "tw:[&_input]:px-2 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:border-b-2 tw:[&_input]:rounded-lg",
  "tw:[&_input]:bg-page tw:[&_input]:text-ink tw:[&_input]:text-[1.05rem] tw:[&_input]:font-semibold",
  "tw:[&_input]:font-sans",
].join(" ");
const RESULT = [
  "tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-6 tw:mt-3 tw:pt-3 tw:border-t tw:border-line tw:text-[.9rem]",
  "tw:text-muted tw:[&_strong]:text-[1.5rem] tw:[&_strong]:font-semibold",
].join(" ");

/** The current files over a waterline, and what's under it: replaced versions, and what deleted files left. */
function Waterline({ body }: { body: Versions }) {
  const parts = [
    { words: "current files", colour: CURRENT, ...body.current },
    { words: "replaced versions", colour: KEPT, ...body.replaced },
    { words: "files deleted since", colour: GOES, ...body.deleted },
  ].filter((part) => part.size);
  return (
    <Panel title="What you see, and what's still billed" note="bytes, by what a plain read gets" step={2}>
      <div class="tw:flex tw:h-7 tw:gap-0.5 tw:rounded-md tw:overflow-hidden tw:my-2.5" aria-hidden="true">
        {parts.map((part) => (
          <i
            key={part.words}
            class={GROW_RIGHT}
            style={{ flexGrow: part.size, flexBasis: 0, minWidth: "3px", background: part.colour, opacity: 0.75 }}
          />
        ))}
      </div>
      <div class={TOOLS}>
        {parts.map((part) => (
          <Swatch key={part.words} colour={part.colour}>
            {`${part.words} ${humanSize(part.size)} in ${whole(part.count)}`}
          </Swatch>
        ))}
      </div>
    </Panel>
  );
}

function DotMark({ dot }: { dot: Dot }) {
  const { version } = dot;
  const left = `${(1 - agePlace(dot.days)) * PERCENT}%`;
  const day = version.at.slice(0, 16).replace("T", " ");
  if (version.is_marker) {
    return (
      <span
        class="tw:absolute tw:top-1/2 tw:-translate-1/2 tw:text-bad tw:font-semibold tw:text-[.95rem] tw:leading-none"
        style={{ left }}
        title={`Deleted ${day}`}
      >
        ×
      </span>
    );
  }
  const colour = version.is_current ? CURRENT : dot.goes ? GOES : KEPT;
  const state = version.is_current ? "current" : dot.goes ? "goes with this rule" : "stays";
  return (
    <span
      class="aa-an-dot tw:absolute tw:top-1/2 tw:-translate-1/2 tw:rounded-full tw:motion-safe:[transition:background-color_.2s,opacity_.2s]"
      style={{
        left,
        width: `${dot.radius * 2}px`,
        height: `${dot.radius * 2}px`,
        background: dot.goes ? "transparent" : colour,
        boxShadow: `inset 0 0 0 1.5px ${colour}`,
        opacity: dot.goes ? 0.75 : 0.9,
      }}
      title={`${humanSize(version.size)}, written ${day}: ${state}`}
    />
  );
}

function Lane({ history, uri, rule, now }: { history: KeyHistory; uri: string; rule: Retention; now: number }) {
  const bucket = uri.slice("s3://".length).split("/")[0] ?? "";
  const folder = folderOfKey(history.key);
  return (
    <>
      <div class={`${LANE_CELL} tw:pr-3`}>
        <a
          class="tw:font-mono tw:text-[.8rem] tw:no-underline tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:[&]:text-ink!"
          href={browseRoute({ uri: `s3://${bucket}/${folder}` })}
          title={history.key}
        >
          <span class="tw:text-muted">{folder}</span>
          {nameOfKey(history.key)}
        </a>
      </div>
      <div class={LANE_CELL}>
        <div class="tw:relative tw:w-full tw:h-full">
          <i class="tw:absolute tw:inset-x-0 tw:top-1/2 tw:h-px tw:bg-line" aria-hidden="true" />
          {dotsOf(history, rule, now).map((dot) => (
            <DotMark key={dot.version.id} dot={dot} />
          ))}
        </div>
      </div>
      <div class={`${LANE_CELL} tw:justify-end tw:text-right tw:leading-tight`}>
        <span>
          {humanSize(history.old.size)}
          <small class="tw:block tw:text-muted">{history.is_deleted ? "deleted" : `${history.old.count} old`}</small>
        </span>
      </div>
    </>
  );
}

interface TimeProps {
  page: LookPage<Versions>;
  rule: Retention;
  onChange: (rule: Retention) => void;
}

function Timelines({ page, rule, onChange }: TimeProps) {
  const track = useRef<HTMLDivElement>(null);
  const now = Date.parse(page.read_at);
  const shown = page.body.histories.slice(0, MOST_LANES);
  const others = page.body.keys_with_old - shown.length;
  return (
    <Panel
      title="Each file's versions through time"
      note={
        others > 0
          ? `the ${shown.length} with the most old bytes, of ${whole(page.body.keys_with_old)}`
          : "today is on the right"
      }
      step={3}
    >
      <div class={`${TOOLS} tw:mb-2`}>
        <Swatch colour={CURRENT}>current</Swatch>
        <Swatch colour={KEPT}>old, stays</Swatch>
        <Swatch colour={GOES}>old, goes with the rule</Swatch>
        <span>× deleted</span>
        <span class="tw:ml-auto">drag the line: the days a version is kept</span>
      </div>
      <div class={LANES}>
        {shown.map((history) => (
          <Lane key={history.key} history={history} uri={page.uri} rule={rule} now={now} />
        ))}
        <div
          ref={track}
          class="tw:absolute tw:top-0 tw:pointer-events-none"
          style={{ left: `${NAMES}px`, right: `${SIZES}px`, height: `${shown.length * LANE}px` }}
        >
          <i
            class="tw:absolute tw:inset-y-0 tw:left-0 tw:bg-bad tw:opacity-[.06]"
            style={{ width: `${(1 - agePlace(rule.days)) * PERCENT}%` }}
            aria-hidden="true"
          />
          <div class="tw:absolute tw:inset-0 tw:[&_>_*]:pointer-events-auto">
            <Handle
              track={track}
              place={agePlace(rule.days)}
              isFromRight
              label="Days an old version is kept"
              value={rule.days}
              valueText={daysWords(rule.days)}
              colour={GOES}
              onPlace={(place) => onChange({ ...rule, days: daysAt(place) })}
              onStep={(direction) => onChange({ ...rule, days: stepped(rule.days, direction) })}
            />
          </div>
        </div>
        <span />
        <div class="tw:relative tw:h-5 tw:mt-1 tw:text-[.74rem] tw:text-muted" aria-hidden="true">
          {TICKS.map((tick, index) => (
            <span
              key={tick.days}
              class={`tw:absolute tw:whitespace-nowrap ${index === 0 ? "tw:-translate-x-full" : index === TICKS.length - 1 ? "" : "tw:-translate-x-1/2"}`}
              style={{ left: `${(1 - agePlace(tick.days)) * PERCENT}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <span />
      </div>
    </Panel>
  );
}

function NumberBox(props: {
  label: string;
  value: number;
  least: number;
  most?: number;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      min={props.least}
      max={props.most}
      aria-label={props.label}
      value={props.value}
      onChange={(event) => {
        const typed = Math.round(Number(event.currentTarget.value));
        const most = props.most ?? Number.POSITIVE_INFINITY;
        props.onChange(Number.isFinite(typed) ? Math.min(most, Math.max(props.least, typed)) : props.value);
      }}
    />
  );
}

function RuleSentence({
  rule,
  freed,
  body,
  onChange,
}: {
  rule: Retention;
  freed: Freed;
  body: Versions;
  onChange: (rule: Retention) => void;
}) {
  const old = body.replaced.size + body.deleted.size;
  const share = old ? Math.round((freed.size / old) * PERCENT) : 0;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="The rule">
      <p class={SENTENCE}>
        Delete old versions
        <NumberBox
          label="Days an old version is kept, typed"
          value={rule.days}
          least={1}
          onChange={(days) => onChange({ ...rule, days })}
        />
        days after they're replaced, but always keep the newest
        <NumberBox
          label="Old versions of each file always kept"
          value={rule.keep}
          least={0}
          most={MOST_KEPT}
          onChange={(keep) => onChange({ ...rule, keep })}
        />
        of each file
      </p>
      <div class={RESULT} role="status">
        <strong class={freed.size ? "tw:text-ok" : ""}>
          {freed.size ? `Frees ${humanSize(freed.size)}, ${money(freed.cost)} a month` : "Frees nothing today"}
        </strong>
        <span>{`${whole(freed.files)} old versions, ${share}% of their bytes, ${retentionWords(rule)}`}</span>
      </div>
      {rule.keep > 0 && body.deleted.size > freed.size ? (
        <p class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:m-0 tw:mt-2 tw:text-[.88rem] tw:text-muted">
          {`Keeping the newest ${rule.keep} also keeps files somebody deleted, ${humanSize(body.deleted.size)} in all, for good.`}
          <button type="button" class={GHOST} onClick={() => onChange({ ...rule, keep: 0 })}>
            Keep none after the days are up
          </button>
        </p>
      ) : null}
    </section>
  );
}

function Numbers({ body }: { body: Versions }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Old versions">
        <dd>
          <Counted value={body.replaced.count + body.deleted.count} format={whole} />
          <small>{`of ${whole(body.keys_with_old)} files`}</small>
        </dd>
      </Stat>
      <Stat label="Their bytes">
        <dd>
          <Counted value={body.replaced.size + body.deleted.size} format={humanSize} />
        </dd>
      </Stat>
      <Stat label="They cost a month">
        <dd>
          <Counted value={body.cost_old} format={money} />
        </dd>
      </Stat>
      <Stat label="Left by deleted files">
        <dd>
          <Counted value={body.deleted.size} format={humanSize} />
          <small>{`${whole(body.deleted_keys)} files`}</small>
        </dd>
      </Stat>
      <Stat label="Delete markers">
        <dd>
          <Counted value={body.markers} format={whole} />
          {body.lone_markers ? <small>{`${whole(body.lone_markers)} over nothing`}</small> : null}
        </dd>
      </Stat>
    </dl>
  );
}

function VersionsBody({ page }: { page: LookPage<Versions> }) {
  const { body } = page;
  const [rule, setRule] = useState(FIRST_RULE);
  const hasOld = body.keys_with_old > 0;
  const [cleaning] = body.cleaned_by;
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      {body.is_whole ? null : (
        <p class={`${B_NOTE} aa-b-warn`} role="status">
          You stopped it: the numbers cover only the versions read so far, in order of name.
        </p>
      )}
      {cleaning ? (
        <p class={`${B_NOTE} aa-b-ok`}>
          {`The bucket's rule ${cleaning.id} already deletes old versions here after ${daysWords(cleaning.days)}${cleaning.keep ? `, keeping the newest ${cleaning.keep}` : ""}.`}
        </p>
      ) : null}
      {hasOld ? (
        <>
          <Numbers body={body} />
          <RuleSentence rule={rule} freed={freedBy(body.by_age, rule)} body={body} onChange={setRule} />
          <Timelines page={page} rule={rule} onChange={setRule} />
          <Waterline body={body} />
          <RuleCommand uri={page.uri} asked={{ old_days: String(rule.days), old_keep: String(rule.keep) }} step={5} />
        </>
      ) : (
        <p
          class={QUIET}
        >{`${whole(body.current.count)} ${body.current.count === 1 ? "file" : "files"} here, ${humanSize(body.current.size)}, and nothing under them.`}</p>
      )}
    </>
  );
}

export function VersionsLook({ uri }: LookProps) {
  const read = useLook<Versions>("versions", uri);
  return (
    <LookFrame
      read={read}
      doing={`Listing every version below ${uri}`}
      reads="names, sizes and dates of every version"
      stopLabel="Stop, and show what's listed"
    >
      {(page) => <VersionsBody page={page} />}
    </LookFrame>
  );
}

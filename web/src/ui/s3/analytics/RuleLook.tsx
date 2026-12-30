/**
 * A lifecycle rule tried on the folder's files before it's added: the rule as a sentence to edit, the files by age with
 * the rule's days as handles to drag, and what it saves worked out as it moves. Under them the same rule to every other
 * class, the year ahead, and the command that adds it beside the rules the bucket has. The rule is in the address, so a
 * finding can open it filled in.
 */

import { Archive, Plus, X, Zap } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { RuleCode } from "../../../api/s3looks";
import type { AgeRow, LifecycleRates, SpacePage } from "../../../api/s3space";
import { AGE_TICKS, agePlace, daysAt, daysWords, stepped } from "../../../lib/ageScale";
import {
  ageBars,
  allowed,
  bestRule,
  CLASS_CATCH,
  classMenu,
  classOptions,
  NEEDS_RESTORE,
  paysBackIn,
  READ_AT_ONCE,
  type Rule,
  type RuleEffect,
  ruleEffect,
  ruleOf,
  ruleOptions,
} from "../../../lib/lifecycleRule";
import { humanSize } from "../../../lib/progress";
import { classWords } from "../../../lib/ranked";
import { analyticsRoute, RULE_LOOK } from "../../../lib/s3Analytics";
import { money } from "../../../lib/s3Plans";
import { Icon } from "../../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, QUIET } from "../../look";
import { OptionMenu } from "../../OptionMenu";
import { whole } from "../../overview/Parts";
import { useRead } from "../../useRead";
import { useWidth } from "../../useWidth";
import type { LookProps } from "./Analytics";
import { LookFrame } from "./LookFrame";
import { LISTED_ONLY, PartlyRead, STOP_LABEL } from "./PartlyRead";
import { COLUMN, Code, Handle, Panel, Swatch, TOOLS } from "./pieces";
import { useSpace } from "./useLook";

const PERCENT = 100;
const BARS_HEIGHT = 190;
const YEAR_HEIGHT = 170;
const MONTHS = 12;
const SETTLED_MS = 350;
const FIRST_DELETE = 365;
const MOVED = "var(--ft-table)";
const DELETED = "var(--bad)";
const KEPT = "color-mix(in srgb, var(--accent) 34%, var(--paper-2))";

const SENTENCE = [
  "aa-an-rule tw:m-0 tw:text-[1.16rem] tw:leading-[2.2] tw:font-medium tw:[&_input]:h-9",
  "tw:[&_input]:mx-1 tw:[&_input]:px-2 tw:[&_input]:border",
  "tw:[&_input]:border-line-2 tw:[&_input]:border-b-2 tw:[&_input]:rounded-lg",
  "tw:[&_input]:bg-page tw:[&_input]:text-ink tw:[&_input]:text-[1.05rem]",
  "tw:[&_input]:font-semibold tw:[&_input]:font-sans tw:[&_input]:w-20",
].join(" ");
const CLASS_FACE = [
  "aa-an-class tw:inline-flex tw:items-center tw:gap-1.5 tw:h-9 tw:mx-1 tw:px-2 tw:border tw:border-solid tw:border-line-2",
  "tw:border-b-2 tw:rounded-lg tw:bg-page tw:text-ink tw:text-[1.05rem] tw:font-semibold tw:font-sans tw:cursor-pointer",
].join(" ");
const CLASS_ICONS = { [READ_AT_ONCE]: Zap, [NEEDS_RESTORE]: Archive };
const DROP = [
  "tw:inline-grid tw:place-items-center tw:w-6 tw:h-6 tw:ml-0.5 tw:border-0 tw:rounded-full tw:bg-transparent",
  "tw:text-muted tw:cursor-pointer tw:align-middle tw:hover:bg-paper-2 tw:hover:text-ink",
].join(" ");
const ADD = `${GHOST} tw:[&]:inline-flex tw:[&]:items-center tw:[&]:gap-1.5 tw:[&]:py-1.5 tw:align-middle tw:[&]:mr-2`;
const RESULT = [
  "aa-an-result tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-6 tw:gap-y-1 tw:mt-3 tw:pt-3 tw:border-t tw:border-line",
  "tw:text-[.9rem] tw:text-muted tw:[&_b]:text-ink tw:[&_strong]:text-[1.5rem] tw:[&_strong]:font-semibold",
  "tw:[&_strong]:[letter-spacing:-.01em]",
].join(" ");
const CLASSES = [
  "aa-an-classes tw:w-full tw:border-collapse tw:text-[.86rem] tw:[&_th]:font-medium tw:[&_th]:text-muted",
  "tw:[&_th]:text-[.76rem] tw:[&_th]:text-left tw:[&_:is(td,th)]:py-2 tw:[&_:is(td,th)]:pr-3 tw:[&_td]:border-t",
  "tw:[&_td]:border-line tw:[&_.aa-num]:text-right tw:[&_.aa-num]:whitespace-nowrap",
  "tw:[&_tr.aa-on_td]:bg-accent-soft tw:[&_tr:not(.aa-on):hover_td]:bg-paper tw:[&_td:first-child]:pl-2.5",
].join(" ");
const PICK_CLASS = [
  "tw:border-0 tw:bg-transparent tw:p-0 tw:font-sans tw:text-[.86rem] tw:font-semibold tw:text-ink tw:cursor-pointer",
  "tw:hover:text-accent",
].join(" ");

type Change = (rule: Rule) => void;

function DaysBox({ label, days, onChange }: { label: string; days: number; onChange: (days: number) => void }) {
  const [text, setText] = useState(String(days));
  useEffect(() => setText(String(days)), [days]);
  const settle = () => {
    const typed = Number(text);
    if (Number.isInteger(typed) && typed > 0) onChange(typed);
    else setText(String(days));
  };
  return (
    <input
      type="number"
      min="1"
      aria-label={label}
      value={text}
      onInput={(event) => setText(event.currentTarget.value)}
      onChange={settle}
    />
  );
}

function Sentence({ rule, rates, onChange }: { rule: Rule; rates: LifecycleRates; onChange: Change }) {
  const { moveAfter, deleteAfter } = rule;
  return (
    <p class={SENTENCE}>
      {moveAfter === null ? (
        <button type="button" class={ADD} onClick={() => onChange({ ...rule, moveAfter: 30 })}>
          <Icon of={Plus} />
          Move files to a cheaper class
        </button>
      ) : (
        <>
          Move files to
          <OptionMenu
            label="Storage class to move files to"
            value={rule.to}
            groups={classMenu(rates)}
            icons={CLASS_ICONS}
            about={() => "Prices are for storing a GB for a month."}
            faceClass={CLASS_FACE}
            onPick={(to) => onChange({ ...rule, to })}
          />
          once they're
          <DaysBox
            label="Days until files move"
            days={moveAfter}
            onChange={(days) => onChange({ ...rule, moveAfter: days })}
          />
          days old
          <button
            type="button"
            class={DROP}
            aria-label="Don't move files"
            onClick={() => onChange({ ...rule, moveAfter: null })}
          >
            <Icon of={X} size={13} alone />
          </button>
        </>
      )}
      {moveAfter !== null && deleteAfter !== null ? <br /> : " "}
      {deleteAfter === null ? (
        <button
          type="button"
          class={ADD}
          onClick={() => onChange({ ...rule, deleteAfter: Math.max(FIRST_DELETE, (moveAfter ?? 0) * 2) })}
        >
          <Icon of={Plus} />
          Delete files
        </button>
      ) : (
        <>
          Delete files once they're
          <DaysBox
            label="Days until files are deleted"
            days={deleteAfter}
            onChange={(days) => onChange({ ...rule, deleteAfter: days })}
          />
          days old
          <button
            type="button"
            class={DROP}
            aria-label="Don't delete files"
            onClick={() => onChange({ ...rule, deleteAfter: null })}
          >
            <Icon of={X} size={13} alone />
          </button>
        </>
      )}
    </p>
  );
}

function payback(effect: RuleEffect): string {
  const months = paysBackIn(effect);
  if (months === null) return "";
  if (effect.once < 0.005) return "nothing to pay first";
  const days = Math.ceil(months * 30);
  return `${money(effect.once)} once, saved back in ${days < 60 ? daysWords(days) : `${Math.round(months)} months`}`;
}

function Result({ effect }: { effect: RuleEffect }) {
  const saving = effect.before - effect.after;
  const share = effect.before ? Math.round((saving / effect.before) * PERCENT) : 0;
  const isCostlier = saving < -0.005;
  const isWorthIt = saving > 0.005;
  return (
    <div class={RESULT} role="status">
      <strong class={isCostlier ? "tw:text-bad" : isWorthIt ? "tw:text-ok" : ""}>
        {isCostlier
          ? `Costs ${money(-saving)} more a month`
          : isWorthIt
            ? `Saves ${money(saving)} a month`
            : "Saves nothing today"}
      </strong>
      <span>
        <b>{money(effect.before)}</b> now, <b>{money(effect.after)}</b> with the rule
        {share > 0 ? `, ${share}% less` : ""}
      </span>
      {isWorthIt ? <span>{payback(effect)}</span> : null}
    </div>
  );
}

function touched(effect: RuleEffect): string {
  const moved = effect.moved.files
    ? `${whole(effect.moved.files)} files move today (${humanSize(effect.moved.size)})`
    : "";
  const gone = effect.deleted.files
    ? `${whole(effect.deleted.files)} are deleted today (${humanSize(effect.deleted.size)})`
    : "";
  const small = effect.tooSmall.files ? `${whole(effect.tooSmall.files)} stay, being under 128 KB` : "";
  return [moved, gone, small].filter(Boolean).join(", ") || "The rule touches no file today";
}

interface AgesProps {
  rows: AgeRow[];
  rates: LifecycleRates;
  rule: Rule;
  effect: RuleEffect;
  onChange: Change;
}

/** The bytes by age with the rule's days as handles: what's right of a handle is old enough. */
function Ages({ rows, rates, rule, effect, onChange }: AgesProps) {
  const track = useRef<HTMLDivElement>(null);
  const bars = ageBars(rows, rule, rates);
  const largest = Math.max(1, ...bars.map((bar) => bar.size));
  const { moveAfter, deleteAfter } = rule;
  return (
    <Panel title="Files by age, and what happens to them" note="drag a handle to change the days" step={2}>
      <div class={`${TOOLS} tw:mb-2`}>
        <Swatch colour={KEPT}>stays as it is</Swatch>
        <Swatch colour={MOVED}>{`moves to ${classWords(rule.to)}`}</Swatch>
        <Swatch colour={DELETED}>is deleted</Swatch>
        <span class="tw:ml-auto" role="status">
          {touched(effect)}
        </span>
      </div>
      <div ref={track} class="aa-an-ages tw:relative tw:mx-3.5" style={{ height: `${BARS_HEIGHT}px` }}>
        {bars.map((bar) => (
          <div
            key={bar.from}
            class="tw:absolute tw:bottom-0 tw:flex tw:flex-col tw:justify-end tw:overflow-hidden tw:rounded-t-[3px]"
            title={`${daysWords(bar.from)} old and up: ${humanSize(bar.size)}`}
            style={{
              left: `${bar.left * PERCENT}%`,
              width: `calc(${(bar.right - bar.left) * PERCENT}% - 2px)`,
              height: `${bar.size ? Math.max(1.5, Math.sqrt(bar.size / largest) * PERCENT) : 0}%`,
            }}
          >
            <i style={{ flexGrow: bar.deleted, flexBasis: 0, background: DELETED, opacity: 0.55 }} />
            <i style={{ flexGrow: bar.moved, flexBasis: 0, background: MOVED, opacity: 0.8 }} />
            <i style={{ flexGrow: bar.kept, flexBasis: 0, background: KEPT }} />
          </div>
        ))}
        <span class="tw:absolute tw:inset-x-0 tw:bottom-0 tw:h-px tw:bg-line-2" aria-hidden="true" />
        {moveAfter === null ? null : (
          <Handle
            track={track}
            place={agePlace(moveAfter)}
            label="Move files after"
            value={moveAfter}
            valueText={daysWords(moveAfter)}
            colour={MOVED}
            onPlace={(place) => onChange({ ...rule, moveAfter: daysAt(place) })}
            onStep={(direction) => onChange({ ...rule, moveAfter: stepped(moveAfter, direction) })}
          />
        )}
        {deleteAfter === null ? null : (
          <Handle
            track={track}
            place={agePlace(deleteAfter)}
            label="Delete files after"
            value={deleteAfter}
            valueText={daysWords(deleteAfter)}
            colour={DELETED}
            onPlace={(place) => onChange({ ...rule, deleteAfter: daysAt(place) })}
            onStep={(direction) => onChange({ ...rule, deleteAfter: stepped(deleteAfter, direction) })}
          />
        )}
      </div>
      <div class="tw:relative tw:h-5 tw:mt-1 tw:mx-3.5 tw:text-[.74rem] tw:text-muted" aria-hidden="true">
        {AGE_TICKS.map((tick, index) => (
          <span
            key={tick.days}
            class={`tw:absolute tw:whitespace-nowrap ${index === 0 ? "" : index === AGE_TICKS.length - 1 ? "tw:-translate-x-full" : "tw:-translate-x-1/2"}`}
            style={{ left: `${agePlace(tick.days) * PERCENT}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
    </Panel>
  );
}

function Classes({ rows, rates, rule, onChange }: Omit<AgesProps, "effect">) {
  const options = classOptions(rows, rule, rates);
  const most = Math.max(0.01, ...options.map((option) => option.saving));
  return (
    <Panel title="The same rule, to another class" note="click one to try it" step={3}>
      <table class={CLASSES}>
        <thead>
          <tr>
            <th>Class</th>
            <th class="tw:w-[26%]">Saves a month</th>
            <th class="aa-num">Once</th>
            <th>Files read back</th>
            <th>To know</th>
          </tr>
        </thead>
        <tbody>
          {options.map(({ storageClass, effect, saving }) => (
            <tr key={storageClass} class={storageClass === rule.to ? "aa-on" : ""}>
              <td class="tw:whitespace-nowrap">
                <button
                  type="button"
                  class={PICK_CLASS}
                  aria-pressed={storageClass === rule.to}
                  onClick={() => onChange({ ...rule, to: storageClass })}
                >
                  {classWords(storageClass)}
                </button>
              </td>
              <td>
                <span class="tw:flex tw:items-center tw:gap-2">
                  <i
                    class="tw:h-1.5 tw:rounded-full tw:bg-ok tw:flex-none"
                    style={{ width: `${Math.max(0, saving / most) * 55}%` }}
                    aria-hidden="true"
                  />
                  <span class="tw:whitespace-nowrap">
                    {saving > 0 ? money(saving) : saving < -0.005 ? `-${money(-saving)}` : "nothing"}
                  </span>
                </span>
              </td>
              <td class="aa-num">{effect.once > 0 ? money(effect.once) : "–"}</td>
              <td class="tw:whitespace-nowrap">{CLASS_CATCH[storageClass]?.reads}</td>
              <td class="tw:text-muted">{CLASS_CATCH[storageClass]?.catch}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/** What a year costs with the rule and without it, on today's files: where the one-time cost is earned back. */
function Year({ effect }: { effect: RuleEffect }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const without = effect.before * MONTHS;
  const withRule = effect.once + effect.after * MONTHS;
  const top = Math.max(without, withRule, 0.01) * 1.08;
  const y = (cost: number) => YEAR_HEIGHT - 18 - (cost / top) * (YEAR_HEIGHT - 30);
  const saved = without - withRule;
  const area = `M0 ${y(0)}L${width} ${y(without)}L${width} ${y(withRule)}L0 ${y(effect.once)}Z`;
  return (
    <Panel title="The year ahead" note="on today's files" step={4}>
      <p class="tw:m-0 tw:mb-2 tw:text-[.88rem]">
        <b class={saved > 0 ? "tw:text-ok" : "tw:text-bad"}>{money(Math.abs(saved))}</b>
        {saved > 0 ? " saved in 12 months" : " more in 12 months"}
      </p>
      <div
        ref={box}
        role="img"
        aria-label={`A year costs ${money(without)} without the rule and ${money(withRule)} with it.`}
      >
        <svg width={width} height={YEAR_HEIGHT} aria-hidden="true" class="tw:block tw:overflow-visible">
          <path d={area} fill={saved > 0 ? "var(--ok)" : "var(--bad)"} opacity="0.12" />
          <line x1="0" x2={width} y1={y(0)} y2={y(0)} stroke="var(--line-2)" />
          <line
            x1="0"
            y1={y(0)}
            x2={width}
            y2={y(without)}
            stroke="var(--muted)"
            stroke-width="2"
            stroke-dasharray="4 4"
          />
          <line x1="0" y1={y(effect.once)} x2={width} y2={y(withRule)} stroke={MOVED} stroke-width="2.5" />
          <text x="0" y={YEAR_HEIGHT - 3} class="tw:text-[11px] tw:fill-muted">
            now
          </text>
          <text x={width} y={YEAR_HEIGHT - 3} text-anchor="end" class="tw:text-[11px] tw:fill-muted">
            in 12 months
          </text>
        </svg>
      </div>
      <div class={`${TOOLS} tw:mt-1`}>
        <Swatch colour="var(--muted)">{`without it ${money(without)}`}</Swatch>
        <Swatch colour={MOVED}>{`with it ${money(withRule)}`}</Swatch>
      </div>
    </Panel>
  );
}

function besideWords(code: RuleCode): string {
  const kept = code.keeps.length;
  const others = kept ? `It keeps the bucket's ${kept === 1 ? "other rule" : `${kept} other rules`}.` : "";
  const swapped = code.replaces ? `It takes the place of the bucket's ${code.replaces} rule.` : "";
  return [others, swapped].filter(Boolean).join(" ") || "The bucket has no other rule.";
}

/** The command that adds the rule, read a moment after it stops changing. */
export function RuleCommand({ uri, asked, step }: { uri: string; asked: Record<string, string>; step: number }) {
  const query = new URLSearchParams({ uri, ...asked }).toString();
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const waiting = setTimeout(() => setSettled(query), SETTLED_MS);
    return () => clearTimeout(waiting);
  }, [query]);
  const { data, error } = useRead<RuleCode>(Object.keys(asked).length ? `api/s3/lifecycle?${settled}` : null);
  if (!Object.keys(asked).length) return null;
  return (
    <Panel title="Add the rule" note="a command to run yourself: nothing here changes the bucket" step={step}>
      {error ? <p class={QUIET}>{error}</p> : null}
      {data?.unread ? (
        <p class={`${B_NOTE} aa-b-warn tw:mb-2`}>
          {`The bucket's own rules couldn't be read (${data.unread}). S3 replaces every rule at once, so check it has none first, or this deletes them.`}
        </p>
      ) : null}
      {data ? (
        <>
          <Code text={data.command} />
          {data.unread ? null : (
            <p
              class={`${QUIET} tw:mb-0 tw:mt-2`}
            >{`${besideWords(data)} S3 replaces every rule at once, so they're all in it.`}</p>
          )}
        </>
      ) : null}
    </Panel>
  );
}

/** Puts the rule in the address without opening it anew, so a reload or a copied link brings it back. */
function useRuleInAddress(uri: string, rule: Rule): void {
  const isFirst = useRef(true);
  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    const waiting = setTimeout(() => {
      history.replaceState(history.state, "", analyticsRoute(uri, RULE_LOOK, ruleOptions(rule)));
    }, SETTLED_MS);
    return () => clearTimeout(waiting);
  }, [rule]);
}

function RuleBody({ space, first }: { space: SpacePage; first: Rule | null }) {
  const { by_age: rows, rates } = space.landscape;
  const [rule, setRule] = useState(() => first ?? bestRule(rows, rates));
  const change = (next: Rule) => setRule(allowed(next));
  const effect = ruleEffect(rows, rule, rates);
  useRuleInAddress(space.uri, rule);
  return (
    <>
      <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 0 }} aria-label="The rule">
        <Sentence rule={rule} rates={rates} onChange={change} />
        <Result effect={effect} />
      </section>
      <Ages rows={rows} rates={rates} rule={rule} effect={effect} onChange={change} />
      <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_330px] tw:gap-4.5 tw:items-start">
        <div class={COLUMN}>
          {rule.moveAfter === null ? null : <Classes rows={rows} rates={rates} rule={rule} onChange={change} />}
          <RuleCommand uri={space.uri} asked={ruleOptions(rule)} step={5} />
        </div>
        <Year effect={effect} />
      </div>
    </>
  );
}

export function RuleLook({ uri, options }: LookProps) {
  const read = useSpace(uri);
  return (
    <LookFrame read={read} doing={`Counting files by age below ${uri}`} reads={LISTED_ONLY} stopLabel={STOP_LABEL}>
      {(space) => (
        <>
          <PartlyRead space={space} onAll={() => read.start({ limit: null })} />
          {space.files ? (
            <RuleBody space={space} first={ruleOf(options)} />
          ) : (
            <p class={QUIET}>There are no files here for a rule to move or delete.</p>
          )}
        </>
      )}
    </LookFrame>
  );
}

/**
 * The lines read, put together by what they say: thousands of lines as a few dozen kinds, what differs from one line to
 * the next marked in each. A click shows a kind's lines; hiding one takes its lines out of the list.
 */

import { Eye, EyeOff } from "lucide-preact";
import { useState } from "preact/hooks";
import type { LinesPage, PagePattern } from "../../api/logs";
import { type PatternOrder, patternsInOrder, signatureParts } from "../../lib/logsPage";
import { Icon } from "../Icon";
import { LevelBadge } from "../LogLook";
import { GHOST, QUIET, SEG } from "../look";
import { whole } from "../overview/Parts";
import { LINE_LEVEL, levelClass } from "./LineList";

const KINDS_SHOWN = 25;
const LIST = "tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden";
const ROW = [
  "aa-lg-kind tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:items-center tw:pr-2 tw:[&+&]:border-t",
  "tw:[&+&]:border-t-line tw:hover:bg-paper tw:[&.aa-hidden]:opacity-50",
].join(" ");
const FACE = [
  "tw:grid tw:grid-cols-[4.2em_96px_4.8em_minmax(0,1fr)] tw:gap-3 tw:items-center tw:w-full tw:py-2 tw:pl-3.5 tw:pr-2",
  "tw:border-0 tw:[background:none] tw:[font:inherit] tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const VARIES = "tw:px-1 tw:rounded tw:bg-paper-2 tw:text-muted tw:text-[.92em]";
const LEAST_BAR = 12;

function Trend({ pattern }: { pattern: PagePattern }) {
  const most = Math.max(1, ...pattern.counts);
  const colour =
    pattern.level === "error" ? "tw:bg-bad" : "tw:bg-[color-mix(in_srgb,var(--accent)_55%,var(--paper-2))]";
  return (
    <span class="tw:flex tw:items-end tw:gap-px tw:h-5" aria-hidden="true">
      {pattern.counts.map((count, place) => (
        <span
          key={place}
          class={`tw:flex-1 tw:min-w-0 ${colour}`}
          style={{ height: count ? `${Math.max(LEAST_BAR, (count / most) * 100)}%` : "0" }}
        />
      ))}
    </span>
  );
}

interface KindProps {
  pattern: PagePattern;
  labels: Map<string, string>;
  isHidden: boolean;
  onPick: () => void;
  onHide: () => void;
}

function Kind({ pattern, labels, isHidden, onPick, onHide }: KindProps) {
  const [first, ...rest] = pattern.groups.map(([name]) => labels.get(name) ?? name);
  return (
    <li class={`${ROW}${levelClass(pattern.level)}${isHidden ? " aa-hidden" : ""}`}>
      <button type="button" class={FACE} title={pattern.headline} onClick={onPick}>
        <span class="tw:font-semibold tw:text-right tw:[font-variant-numeric:tabular-nums]">
          {whole(pattern.count)}
        </span>
        <Trend pattern={pattern} />
        <span class={LINE_LEVEL}>
          <LevelBadge level={pattern.level} />
        </span>
        <span class="tw:min-w-0">
          <span class="tw:block tw:font-mono tw:text-[.78rem] tw:leading-[1.6] tw:line-clamp-2 tw:[overflow-wrap:anywhere]">
            {signatureParts(pattern.signature).map((part, index) =>
              part.varies ? (
                <span key={index} class={VARIES}>
                  {part.text}
                </span>
              ) : (
                part.text
              ),
            )}
          </span>
          <span class="tw:text-muted tw:text-[.75rem]">{rest.length ? `${first} and ${rest.length} more` : first}</span>
        </span>
      </button>
      <button
        type="button"
        class={GHOST}
        aria-pressed={isHidden}
        aria-label={`${isHidden ? "Show" : "Hide"} the lines like ${pattern.headline}`}
        onClick={onHide}
      >
        <Icon of={isHidden ? Eye : EyeOff} /> {isHidden ? "Show" : "Hide"}
      </button>
    </li>
  );
}

interface PatternsProps {
  page: LinesPage;
  hidden: string[];
  onPick: (pattern: string) => void;
  onHide: (pattern: string) => void;
}

export function Patterns({ page, hidden, onPick, onHide }: PatternsProps) {
  const [order, setOrder] = useState<PatternOrder>("most");
  const [most, setMost] = useState(KINDS_SHOWN);
  const labels = new Map(page.groups.map((group) => [group.name, group.label]));
  const patterns = patternsInOrder(page.patterns, order);
  const missing = page.patterns_there - page.patterns.length;
  return (
    <div>
      <div class="tw:flex tw:items-center tw:gap-3 tw:mb-2">
        <span class={QUIET}>
          {`${whole(page.totals.lines)} lines say ${whole(page.patterns_there)} different things. Click one for its lines.`}
        </span>
        <fieldset class={`${SEG} tw:ml-auto`} aria-label="Order">
          {(["most", "rarest"] as const).map((each) => (
            <button key={each} type="button" class={order === each ? "aa-on" : ""} onClick={() => setOrder(each)}>
              {each === "most" ? "Most often" : "Rarest first"}
            </button>
          ))}
        </fieldset>
      </div>
      <ul class={LIST} aria-label="Kinds of line">
        {patterns.slice(0, most).map((pattern) => (
          <Kind
            key={pattern.key}
            pattern={pattern}
            labels={labels}
            isHidden={hidden.includes(pattern.key)}
            onPick={() => onPick(pattern.key)}
            onHide={() => onHide(pattern.key)}
          />
        ))}
      </ul>
      {patterns.length > most ? (
        <button type="button" class={`${GHOST} tw:mt-2.5`} onClick={() => setMost(most + KINDS_SHOWN)}>
          {`Show more (${patterns.length - most} left)`}
        </button>
      ) : null}
      {missing > 0 ? <p class={`${QUIET} tw:mt-2`}>{`${whole(missing)} rarer kinds aren't listed.`}</p> : null}
    </div>
  );
}

/** The fields the JSON lines share, the value most errors hold first: a click asks for one, the minus leaves it out. */

import { Minus } from "lucide-preact";
import type { Facet, FacetValue } from "../../api/logs";
import { isAskable } from "../../lib/logsPage";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { whole } from "../overview/Parts";

const FACETS_SHOWN = 4;
const VALUE = [
  "aa-lg-value tw:relative tw:flex tw:flex-1 tw:min-w-0 tw:items-center tw:gap-2 tw:py-0.5 tw:px-2 tw:border-0 tw:rounded",
  "tw:[background:none] tw:[font:inherit] tw:text-ink tw:text-left tw:cursor-pointer tw:hover:bg-accent-soft",
  "tw:disabled:cursor-default tw:disabled:hover:bg-transparent",
].join(" ");

export type OnTerm = (name: string, value: string, isOut: boolean) => void;

interface ValueProps {
  facet: Facet;
  value: FacetValue;
  onTerm: OnTerm;
}

function Value({ facet, value, onTerm }: ValueProps) {
  const canAsk = isAskable(facet.name, value.text);
  const width = `${(value.lines / facet.lines) * 100}%`;
  const failing = `${(value.errors / value.lines) * 100}%`;
  const words = `${whole(value.lines)} lines, ${whole(value.errors)} of them errors`;
  return (
    <li class="tw:group tw:flex tw:items-center tw:gap-1 tw:text-[.8rem]">
      <button
        type="button"
        class={VALUE}
        disabled={!canAsk}
        title={`${facet.name}:${value.text}: ${words}`}
        onClick={() => onTerm(facet.name, value.text, false)}
      >
        <span
          class="tw:absolute tw:inset-y-0.5 tw:left-0 tw:rounded tw:bg-paper-2 tw:overflow-hidden"
          style={{ width }}
        >
          <span class="tw:block tw:h-full tw:bg-bad tw:opacity-25" style={{ width: failing }} />
        </span>
        <span class="tw:relative tw:flex-1 tw:min-w-0 tw:font-mono tw:text-[.77rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {value.text}
        </span>
        <span class="tw:relative tw:text-muted tw:[font-variant-numeric:tabular-nums]">{whole(value.lines)}</span>
      </button>
      <button
        type="button"
        class={`${GHOST} tw:opacity-0 tw:group-hover:opacity-100 tw:focus-visible:opacity-100 tw:px-1!`}
        aria-label={`Leave out ${facet.name}:${value.text}`}
        disabled={!canAsk}
        onClick={() => onTerm(facet.name, value.text, true)}
      >
        <Icon of={Minus} alone />
      </button>
    </li>
  );
}

function sharedWords(facet: Facet): string {
  const shared = facet.values.find((value) => value.text === facet.stands_out);
  if (!facet.stands_out || !shared) return "";
  const errors = facet.values.reduce((sum, value) => sum + value.errors, 0);
  return `on ${whole(shared.errors)} of ${whole(errors)} errors`;
}

export function Facets({ facets, onTerm }: { facets: Facet[]; onTerm: OnTerm }) {
  if (!facets.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Fields to filter by">
      <div class={OV_PANEL_HEAD}>
        <h2>Fields to filter by</h2>
        <span>errors in red</span>
      </div>
      <div class="tw:flex tw:flex-col tw:gap-3">
        {facets.slice(0, FACETS_SHOWN).map((facet) => (
          <div key={facet.name} class="aa-lg-facet">
            <p class="tw:flex tw:justify-between tw:gap-2 tw:m-0 tw:mb-0.5 tw:text-[.78rem]">
              <span class="tw:font-mono tw:text-muted">{facet.name}</span>
              <span class="tw:text-bad">{sharedWords(facet)}</span>
            </p>
            <ul class="tw:m-0 tw:p-0 tw:list-none">
              {facet.values.map((value) => (
                <Value key={value.text} facet={facet} value={value} onTerm={onTerm} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

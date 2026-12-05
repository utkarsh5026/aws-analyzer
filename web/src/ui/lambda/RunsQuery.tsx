/**
 * What the Logs tab adds over the runs to ask about their fields, as runs() does in a notebook: the Sort and Group by
 * menus (the server orders and sums the runs up, sort= and group_by=), the list of fields the runs have (Lambda's,
 * then the ones the function logs, each a click into the search box, which reads `duration > 15s and cold` as a
 * query), what a query did in a sentence, and the runs summed up per value of the field grouped by, a click on a group
 * keeping its runs in the list under it.
 */

import { Braces, ListFilter } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { RunField, RunGroup } from "../../api/types";
import { runTime } from "../../lib/runs";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const MENU = [
  "aa-runs-menu tw:inline-flex tw:items-center tw:gap-1.5 tw:text-[.82rem] tw:text-muted tw:[&_select]:py-[5px]",
  "tw:[&_select]:px-2 tw:[&_select]:border tw:[&_select]:border-line-2 tw:[&_select]:rounded-[7px]",
  "tw:[&_select]:bg-surface tw:[&_select]:text-ink tw:[&_select]:max-w-[15em]",
].join(" ");
const FIELDS = [
  "aa-runs-fields tw:relative tw:[&_summary]:list-none tw:[&_summary::-webkit-details-marker]:hidden",
  "tw:[&_summary]:cursor-pointer",
].join(" ");
const FIELDS_PANEL = [
  "aa-runs-fields-panel tw:absolute tw:z-20 tw:right-0 tw:top-[calc(100%+6px)] tw:w-[min(520px,80vw)]",
  "tw:max-h-[420px] tw:overflow-y-auto tw:bg-surface tw:border tw:border-line tw:rounded-[10px]",
  "tw:[box-shadow:0_12px_32px_rgb(0_0_0/.14)] tw:p-2",
].join(" ");
const FIELD = [
  "aa-runs-field tw:grid tw:grid-cols-[minmax(0,13em)_minmax(0,1fr)_auto] tw:gap-3 tw:items-baseline tw:w-full",
  "tw:py-1.5 tw:px-2 tw:rounded-md tw:border-0 tw:[background:none] tw:text-left tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&_code]:text-accent-deep tw:[&_code]:text-[.8rem] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const FIELD_HEAD =
  "tw:mt-2 tw:mb-1 tw:mx-2 tw:text-[.7rem] tw:font-semibold tw:uppercase tw:tracking-[.07em] tw:text-muted";
const GROUPS = [
  "aa-runs-groups tw:w-full tw:border tw:border-line tw:rounded-[10px] tw:bg-surface tw:overflow-hidden",
  "tw:[border-collapse:separate] tw:[border-spacing:0] tw:text-[.84rem]",
  "tw:[&_th]:text-left tw:[&_th]:font-semibold tw:[&_th]:text-[.7rem] tw:[&_th]:uppercase tw:[&_th]:tracking-[.06em]",
  "tw:[&_th]:text-muted tw:[&_th]:py-2 tw:[&_th]:px-3 tw:[&_th]:bg-paper",
  "tw:[&_td]:py-2 tw:[&_td]:px-3 tw:[&_td]:border-t tw:[&_td]:border-line",
  "tw:[&_.aa-num]:text-right tw:[&_.aa-num]:[font-variant-numeric:tabular-nums]",
].join(" ");
const GROUP_ROW = [
  "aa-runs-group tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
  "tw:[&:focus-visible]:[outline:2px_solid_var(--focus)] tw:[&:focus-visible]:[outline-offset:-2px]",
].join(" ");
const SHARE = "tw:inline-block tw:h-1.5 tw:rounded-full tw:bg-accent tw:align-middle";

/** One choice of a menu: what it says, and the value it picks. */
export interface MenuChoice {
  label: string;
  value: string;
}

interface MenuProps {
  label: string;
  choices: MenuChoice[];
  value: string;
  onPick: (value: string) => void;
}

/** A labelled menu: Sort or Group by. */
export function RunsMenu({ label, choices, value, onPick }: MenuProps) {
  return (
    <label class={MENU}>
      {label}
      <select value={value} onChange={(event) => onPick(event.currentTarget.value)}>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function FieldLine({ field, onPick }: { field: RunField; onPick: (name: string) => void }) {
  return (
    <button type="button" class={FIELD} onClick={() => onPick(field.name)} title={`Add ${field.name} to the search`}>
      <code>{field.name}</code>
      <span class="tw:text-muted tw:text-[.8rem]">{field.logged ? "" : field.about}</span>
      <span class="tw:text-muted tw:text-[.75rem] tw:whitespace-nowrap">{`${field.runs} runs`}</span>
    </button>
  );
}

/**
 * The fields the runs have, in a panel under its button: Lambda's, then the function's own. A click puts the field in
 * the search box and closes the panel; a click outside closes it too.
 */
export function FieldsList({ fields, onPick }: { fields: RunField[]; onPick: (name: string) => void }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const pressed = (event: MouseEvent) => {
      if (box.current?.open && !box.current.contains(event.target as Node)) box.current.open = false;
    };
    document.addEventListener("mousedown", pressed);
    return () => document.removeEventListener("mousedown", pressed);
  }, []);
  const own = fields.filter((field) => !field.logged);
  const logged = fields.filter((field) => field.logged);
  const pick = (name: string) => {
    if (box.current) box.current.open = false;
    onPick(name);
  };
  return (
    <details class={FIELDS} ref={box}>
      <summary class={`${GHOST} tw:[font:inherit]`}>
        <Icon of={Braces} />
        Fields
      </summary>
      <div class={FIELDS_PANEL} role="dialog" aria-label="Fields to search, sort and group by">
        <p class="tw:m-0 tw:mx-2 tw:mt-1 tw:text-[.8rem] tw:text-muted">
          Compare one in the search box (<code>duration &gt; 15s and cold</code>, <code>memory_share &gt; 80%</code>,{" "}
          <code>error_type == KeyError</code>), or sort and group by it.
        </p>
        {logged.length ? <p class={FIELD_HEAD}>Logged by the function</p> : null}
        {logged.map((field) => (
          <FieldLine key={field.name} field={field} onPick={pick} />
        ))}
        <p class={FIELD_HEAD}>Lambda's</p>
        {own.map((field) => (
          <FieldLine key={field.name} field={field} onPick={pick} />
        ))}
      </div>
    </details>
  );
}

interface GroupsProps {
  by: string;
  groups: RunGroup[];
  picked: string;
  onPick: (value: string) => void;
}

/** The runs summed up per value of the field grouped by; a click keeps a group's runs in the list, again shows all. */
export function GroupTable({ by, groups, picked, onPick }: GroupsProps) {
  const most = Math.max(1, ...groups.map((group) => group.runs));
  return (
    <table class={GROUPS}>
      <caption class="tw:text-left tw:text-[.8rem] tw:text-muted tw:pb-1.5">
        <Icon of={ListFilter} />
        {` The runs by ${by}: a click keeps a group's runs in the list below.`}
      </caption>
      <thead>
        <tr>
          <th>{by}</th>
          <th class="aa-num">Runs</th>
          <th class="aa-num">Failed</th>
          <th class="aa-num">Cold</th>
          <th class="aa-num">Median</th>
          <th class="aa-num">Longest</th>
          <th>Share</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => {
          const isPicked = group.value === picked;
          const choose = () => onPick(isPicked ? "" : group.value);
          return (
            <tr
              key={group.value}
              class={`${GROUP_ROW}${isPicked ? " aa-on" : ""}`}
              tabIndex={0}
              aria-selected={isPicked}
              onClick={choose}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  choose();
                }
              }}
            >
              <td class="tw:font-mono tw:[overflow-wrap:anywhere]">{group.value}</td>
              <td class="aa-num">{group.runs}</td>
              <td class={`aa-num${group.failed ? " tw:text-bad" : ""}`}>{group.failed}</td>
              <td class="aa-num">{group.cold}</td>
              <td class="aa-num">{runTime(group.median_ms)}</td>
              <td class="aa-num">{runTime(group.slowest_ms)}</td>
              <td class="tw:w-[18%]">
                <span class={SHARE} style={{ width: `${Math.round((group.runs / most) * 100)}%` }} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

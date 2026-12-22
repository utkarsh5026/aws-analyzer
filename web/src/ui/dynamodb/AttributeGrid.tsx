/**
 * What each kind of item holds: a row per attribute (a map's fields under it) and a column per kind of item, each cell
 * filled by how many of that kind have it, then its commonest values. A click on a kind's head keeps its attributes, a
 * click on a row opens it (AttributePanel).
 */

import { KeyRound } from "lucide-preact";
import { useState } from "preact/hooks";
import type { ItemKind, SchemaAttribute, SchemaPage } from "../../api/dynamodb";
import { hasCommonValues, isMixed, realTypes, shareWords, valuesWords } from "../../lib/tableSchema";
import { Icon } from "../Icon";
import { GHOST, PILL } from "../look";
import { partColour } from "../overview/Parts";

const PERCENT = 100;
const ROWS_AT_FIRST = 100;
const VALUES_SHOWN = 3;
const INDENT_PX = 18;

const GRID = [
  "aa-ddb-shape tw:w-full tw:border-separate tw:border-spacing-0 tw:text-[.84rem] tw:table-fixed",
  "tw:[&_:is(th,td)]:py-[7px] tw:[&_:is(th,td)]:px-2.5 tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-b-line",
  "tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:font-normal tw:[&_thead_th]:align-bottom",
  "tw:[&_thead_th]:text-muted tw:[&_thead_th]:text-[.76rem] tw:[&_tbody_tr:last-child_:is(th,td)]:border-b-0",
].join(" ");
const ROW = "aa-ddb-attr tw:cursor-pointer tw:hover:[&_:is(th,td)]:bg-paper tw:[&.aa-on_:is(th,td)]:bg-paper-2";
const NAME = [
  "tw:max-w-full tw:p-0 tw:border-0 tw:bg-transparent tw:text-ink tw:font-mono tw:text-[.82rem] tw:font-medium",
  "tw:text-left tw:cursor-pointer tw:[overflow-wrap:anywhere]",
].join(" ");
const KIND_HEAD = [
  "aa-ddb-kind tw:block tw:w-full tw:p-0 tw:border-0 tw:bg-transparent tw:text-left tw:text-muted tw:cursor-pointer",
  "tw:font-sans tw:text-[.76rem] tw:[&_strong]:block tw:[&_strong]:font-mono tw:[&_strong]:text-[.76rem] tw:[&_strong]:font-medium",
  "tw:[&_strong]:text-ink tw:[&_strong]:[overflow-wrap:anywhere] tw:hover:[&_strong]:text-accent",
  "tw:[&.aa-on_strong]:text-accent tw:[&.aa-on_strong]:underline tw:[&.aa-on_strong]:underline-offset-4",
].join(" ");
const TRACK = "tw:relative tw:block tw:h-[18px] tw:rounded-[5px] tw:overflow-hidden tw:bg-paper-2";
const FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:[transform-origin:left] tw:bg-[color-mix(in_srgb,var(--accent)_38%,var(--surface))]",
  "tw:motion-safe:[animation:aa-grow-right_.8s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");
const FILL_WORDS = "tw:absolute tw:inset-0 tw:pl-1.5 tw:text-[.72rem] tw:leading-[18px] tw:text-ink";
const VALUES_BAR = "tw:flex tw:gap-px tw:h-1.5 tw:mb-1 tw:rounded-[3px] tw:overflow-hidden tw:bg-paper-2";
const VALUES_WORDS = "tw:block tw:truncate tw:text-muted tw:text-[.78rem]";

function KindCell({ held, kind }: { held: number; kind: ItemKind }) {
  const share = kind.items ? held / kind.items : 0;
  const counts = `${held.toLocaleString("en-US")} of ${kind.items.toLocaleString("en-US")} ${kind.label}`;
  if (!held) return <td class="tw:text-line-2" title={counts} aria-label="none" />;
  return (
    <td title={counts}>
      <span class={TRACK}>
        <i class={FILL} style={{ width: `${share * PERCENT}%` }} />
        <span class={FILL_WORDS}>{shareWords(share)}</span>
      </span>
    </td>
  );
}

function Values({ attribute }: { attribute: SchemaAttribute }) {
  const { values, items } = attribute;
  if (!hasCommonValues(attribute)) return <span class={VALUES_WORDS}>{valuesWords(attribute)}</span>;
  const shown = values.slice(0, VALUES_SHOWN);
  const words = shown.map((value) => `${value.text} ${shareWords(value.items / items)}`).join(" · ");
  return (
    <>
      <span class={VALUES_BAR} aria-hidden="true">
        {values.map((value, at) => (
          <i key={at} style={{ width: `${(PERCENT * value.items) / items}%`, background: partColour(at) }} />
        ))}
      </span>
      <span class={VALUES_WORDS}>{words}</span>
    </>
  );
}

function TypeWords({ attribute }: { attribute: SchemaAttribute }) {
  const names = realTypes(attribute).map((type) => type.name);
  if (isMixed(attribute)) return <span class={`${PILL} aa-tone-warn`}>{names.join(" or ")}</span>;
  return <span class="tw:text-muted">{names[0] ?? "null"}</span>;
}

interface RowProps {
  attribute: SchemaAttribute;
  kinds: ItemKind[];
  isOpen: boolean;
  isNarrow: boolean;
  /** Whether the map it's a field of is in the list above it; without it the whole path is its name. */
  isUnderMap: boolean;
  onOpen: () => void;
}

function AttributeRow({ attribute, kinds, isOpen, isNarrow, isUnderMap, onOpen }: RowProps) {
  const isKey = attribute.roles.length > 0;
  return (
    <tr class={`${ROW}${isOpen ? " aa-on" : ""}`} onClick={onOpen}>
      <th scope="row">
        <span class="tw:block" style={{ paddingLeft: `${isUnderMap ? attribute.depth * INDENT_PX : 0}px` }}>
          <button type="button" class={NAME} aria-pressed={isOpen} title={attribute.path}>
            {isUnderMap ? attribute.name : attribute.path}
          </button>
          {isKey ? (
            <span class="tw:flex tw:items-center tw:gap-1 tw:text-muted tw:text-[.74rem]">
              <Icon of={KeyRound} size={11} />
              {attribute.roles.join(", ")}
            </span>
          ) : null}
        </span>
      </th>
      <td>
        <TypeWords attribute={attribute} />
      </td>
      {kinds.map((kind, at) => (
        <KindCell key={kind.label} held={attribute.by_kind[at] ?? 0} kind={kind} />
      ))}
      {isNarrow ? null : (
        <td>
          <Values attribute={attribute} />
        </td>
      )}
    </tr>
  );
}

/** The map an attribute is a field of: 'address' for 'address.city', '' at the top. */
function parentOf({ path, name, depth }: SchemaAttribute): string {
  return depth ? path.slice(0, -(name.length + 1)) : "";
}

interface GridProps {
  page: SchemaPage;
  attributes: SchemaAttribute[];
  /** The kind whose attributes are kept, '' for every kind. */
  kind: string;
  /** The open attribute's path, '' when none is. */
  open: string;
  onKind: (label: string) => void;
  onOpen: (path: string) => void;
}

function KindHead({ kind, isOn, onPick }: { kind: ItemKind; isOn: boolean; onPick: () => void }) {
  const title = isOn ? "Show every attribute again" : `Only the attributes of ${kind.label}`;
  return (
    <th scope="col">
      <button
        type="button"
        class={`${KIND_HEAD}${isOn ? " aa-on" : ""}`}
        aria-pressed={isOn}
        title={title}
        onClick={onPick}
      >
        <strong>{kind.label}</strong>
        {`${kind.items.toLocaleString("en-US")} item${kind.items === 1 ? "" : "s"}`}
      </button>
    </th>
  );
}

/** The grid, its values column left out while an attribute is open beside it. */
export function AttributeGrid({ page, attributes, kind, open, onKind, onOpen }: GridProps) {
  const [showsAll, setShowsAll] = useState(false);
  const { kinds } = page;
  const shown = showsAll ? attributes : attributes.slice(0, ROWS_AT_FIRST);
  const isNarrow = open !== "";
  const listed = new Set(attributes.map((attribute) => attribute.path));
  return (
    <>
      <table class={GRID}>
        <colgroup>
          <col class="tw:w-[24%]" />
          <col class="tw:w-[132px]" />
          {kinds.map((each) => (
            <col key={each.label} />
          ))}
          {isNarrow ? null : <col class={kinds.length > 1 ? "tw:w-[30%]" : "tw:w-[45%]"} />}
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Attribute</th>
            <th scope="col">Type</th>
            {kinds.length > 1 ? (
              kinds.map((each) => (
                <KindHead
                  key={each.label}
                  kind={each}
                  isOn={each.label === kind}
                  onPick={() => onKind(each.label === kind ? "" : each.label)}
                />
              ))
            ) : (
              <th scope="col">In how many items</th>
            )}
            {isNarrow ? null : <th scope="col">Values</th>}
          </tr>
        </thead>
        <tbody>
          {shown.map((attribute) => (
            <AttributeRow
              key={attribute.path}
              attribute={attribute}
              kinds={kinds}
              isOpen={attribute.path === open}
              isNarrow={isNarrow}
              isUnderMap={listed.has(parentOf(attribute))}
              onOpen={() => onOpen(attribute.path === open ? "" : attribute.path)}
            />
          ))}
        </tbody>
      </table>
      {shown.length < attributes.length ? (
        <button type="button" class={`${GHOST} tw:mt-2`} onClick={() => setShowsAll(true)}>
          {`Show all ${attributes.length.toLocaleString("en-US")}`}
        </button>
      ) : null}
    </>
  );
}

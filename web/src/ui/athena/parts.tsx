/**
 * What Athena's tabs and a table's page share: a pill for how something stands, SQL in colour on a line or whole with
 * Copy, a finding laid out beside the thing it's about, the Python that runs a query, a menu, a search box and the
 * list of queries.
 */

import { Search } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { ListedQuery } from "../../api/athena";
import type { PageFinding } from "../../api/errors";
import { CopyButton, Prose } from "../../blocks/actions";
import { Commands } from "../../blocks/Findings";
import { cliCommands } from "../../blocks/findingParts";
import { changedAgo } from "../../lib/ago";
import { stateWords } from "../../lib/athenaPage";
import { monthlyMoney } from "../../lib/functionList";
import { secondsWords } from "../../lib/machinePage";
import { humanSize } from "../../lib/progress";
import { sqlPieces } from "../../lib/sql";
import { Command } from "../apigateway/TabParts";
import { Icon } from "../Icon";
import { CHIP, SEG } from "../look";
import { GROUP } from "../overview/Parts";

const PILL = [
  "aa-at-pill tw:inline-block tw:py-px tw:px-2 tw:rounded-full tw:text-[.74rem] tw:font-semibold tw:whitespace-nowrap",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-bad]:text-bad",
  "tw:[&.aa-tone-warn]:bg-warn-soft tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-live]:bg-accent-soft",
  "tw:[&.aa-tone-live]:text-accent-deep tw:[&.aa-tone-ok]:text-ok",
  "tw:[&.aa-tone-ok]:[background:color-mix(in_srgb,var(--ok)_9%,var(--surface))]",
].join(" ");
const SQL_BOX = [
  "aa-at-sql tw:relative tw:m-0 tw:py-2.5 tw:pr-[84px] tw:pl-3 tw:rounded-lg tw:bg-paper tw:border tw:border-line",
  "tw:font-mono tw:text-[.78rem] tw:leading-[1.6] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:text-ink",
  "tw:max-h-[320px] tw:overflow-auto tw:[&>button]:absolute tw:[&>button]:top-1.5 tw:[&>button]:right-1.5",
].join(" ");
const SEARCH = [
  "aa-at-search tw:flex tw:items-center tw:gap-2 tw:flex-1 tw:min-w-[240px] tw:py-[5px] tw:px-2.5",
  "tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-surface tw:text-muted",
  "tw:[&_input]:flex-1 tw:[&_input]:border-0 tw:[&_input]:bg-transparent tw:[&_input]:[font:inherit]",
  "tw:[&_input]:text-ink tw:[&_input]:outline-none tw:focus-within:border-accent",
].join(" ");
const MENU = [
  "aa-at-menu tw:py-1 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-surface tw:text-ink",
  "tw:text-[.82rem] tw:[font-family:inherit] tw:max-w-[220px] tw:cursor-pointer tw:hover:border-accent",
].join(" ");
const COLUMNS_OF_QUERY = "tw:grid tw:grid-cols-[82px_84px_minmax(0,1fr)_76px_64px_56px] tw:gap-3 tw:items-center";
const QUERY_ROW = [
  `aa-at-query ${COLUMNS_OF_QUERY} tw:w-full tw:py-2 tw:px-3.5 tw:border-0 tw:border-t tw:border-line`,
  "tw:bg-transparent tw:text-left tw:text-ink! tw:text-[.8rem] tw:[font-family:inherit] tw:no-underline",
  "tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const QUERY_HEAD = [
  `${COLUMNS_OF_QUERY} tw:py-2 tw:px-3.5 tw:bg-paper tw:text-muted tw:text-[.7rem] tw:font-semibold`,
  "tw:uppercase tw:tracking-[.06em] tw:sticky tw:top-0 tw:z-1",
].join(" ");
const NUMBER = "tw:text-right tw:[font-variant-numeric:tabular-nums] tw:whitespace-nowrap";

/** A label and values under it, as a definition list. */
export const FACTS = [
  "aa-at-facts tw:grid tw:grid-cols-[112px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-[7px] tw:my-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
/** The rows of a list, in a card that scrolls. */
export const LIST = "tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-auto tw:max-h-[760px]";

/** How something stands, in a word or two. */
export function Pill({ label, tone }: { label: string; tone: string }) {
  return <span class={`${PILL}${tone ? ` aa-tone-${tone}` : ""}`}>{label}</span>;
}

/** SQL in colour, as text. */
export function SqlText({ sql }: { sql: string }) {
  return (
    <span class="aa-code-lines">
      {sqlPieces(sql).map((piece, index) => (
        <span key={index} class={piece.style}>
          {piece.text}
        </span>
      ))}
    </span>
  );
}

/** A statement whole, in colour, with Copy in its corner. */
export function SqlBlock({ sql }: { sql: string }) {
  return (
    <pre class={SQL_BOX}>
      <SqlText sql={sql} />
      <CopyButton text={sql} />
    </pre>
  );
}

/** A finding beside the thing it's about: its headline, its points and its commands whole. */
export function FindingBox({ finding }: { finding: PageFinding }) {
  const tone = finding.level === "warn" ? "tw:bg-warn-soft tw:border-warn-ring" : "tw:bg-paper tw:border-line";
  return (
    <div class={`aa-at-finding tw:py-2.5 tw:px-3 tw:rounded-lg tw:border tw:text-[.84rem] ${tone}`}>
      <p class="tw:m-0 tw:font-semibold">
        <Prose parts={finding.headline} shortCli />
      </p>
      {finding.points.map((point, index) => (
        <p key={index} class="tw:mt-1 tw:mb-0">
          <Prose parts={point} shortCli />
        </p>
      ))}
      <Commands actions={cliCommands(finding)} />
    </div>
  );
}

/** The Python that runs a query, with boto3 or into a DataFrame. */
export function PythonFor({ boto3, pandas }: { boto3: string; pandas: string }) {
  const [isPandas, setPandas] = useState(false);
  return (
    <div class="aa-at-python">
      <div class="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-2">
        <h4 class={`${GROUP} tw:flex-1 tw:my-0`}>Run it from Python</h4>
        <fieldset class={SEG} aria-label="Which library">
          <button type="button" class={isPandas ? "" : "aa-on"} onClick={() => setPandas(false)}>
            boto3
          </button>
          <button type="button" class={isPandas ? "aa-on" : ""} onClick={() => setPandas(true)}>
            pandas
          </button>
        </fieldset>
      </div>
      <Command text={isPandas ? pandas : boto3} />
    </div>
  );
}

/** A search box with its magnifying glass. */
export function SearchBox(props: { value: string; label: string; onType: (text: string) => void }) {
  return (
    <label class={SEARCH}>
      <Icon of={Search} size={14} />
      <input
        type="search"
        value={props.value}
        aria-label={props.label}
        placeholder={props.label}
        onInput={(event) => props.onType((event.target as HTMLInputElement).value)}
      />
    </label>
  );
}

/** A menu of the values a list holds, the one for none first; nothing when there's only one to pick. */
export function Menu(props: {
  label: string;
  value: string;
  options: { value: string; count: number }[];
  onPick: (value: string) => void;
  /** What picking none means. */
  none?: string;
}) {
  const { label, value, options, onPick, none = "any" } = props;
  if (options.length < 2 && !value) return null;
  return (
    <select
      class={MENU}
      aria-label={label}
      value={value}
      onChange={(event) => onPick((event.target as HTMLSelectElement).value)}
    >
      <option value="">{`${label}: ${none}`}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{`${option.value} (${option.count})`}</option>
      ))}
    </select>
  );
}

/** The chips over a list, each with how many it keeps; one that keeps none isn't offered. */
export function Chips(props: {
  chips: { key: string; label: string }[];
  counts: Record<string, number>;
  picked: string;
  onPick: (key: string) => void;
}) {
  const { chips, counts, picked, onPick } = props;
  return (
    <>
      {chips
        .filter((chip) => !chip.key || counts[chip.key] || chip.key === picked)
        .map((chip) => (
          <button
            key={chip.key}
            type="button"
            class={`${CHIP}${chip.key === picked ? " aa-on" : ""}`}
            aria-pressed={chip.key === picked}
            onClick={() => onPick(chip.key)}
          >
            {chip.label}
            <small class="tw:opacity-70">{counts[chip.key] ?? 0}</small>
          </button>
        ))}
    </>
  );
}

function QueryCells({ query }: { query: ListedQuery }) {
  const { label, tone } = stateWords(query.state);
  return (
    <>
      <span class="tw:text-muted tw:whitespace-nowrap">{changedAgo(query.submitted) || "—"}</span>
      <span>
        <Pill label={label} tone={tone} />
      </span>
      <span class="tw:font-mono tw:text-[.76rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        <SqlText sql={query.sql} />
      </span>
      <span class={NUMBER}>{query.scanned ? humanSize(query.scanned) : "—"}</span>
      <span class={NUMBER}>{query.cost ? monthlyMoney(query.cost) : "—"}</span>
      <span class={`${NUMBER} tw:text-muted`}>{secondsWords(query.seconds)}</span>
    </>
  );
}

/** Queries as lines: picked in place with `onPick`, or each a link to it (`hrefFor`). */
export function QueryList(props: {
  queries: ListedQuery[];
  picked?: string;
  onPick?: (query: ListedQuery) => void;
  hrefFor?: (query: ListedQuery) => string;
  children?: ComponentChildren;
}) {
  const { queries, picked, onPick, hrefFor } = props;
  return (
    <div class={`aa-at-queries ${LIST}`}>
      <div class={QUERY_HEAD}>
        <span>When</span>
        <span>State</span>
        <span>Query</span>
        <span class="tw:text-right">Scanned</span>
        <span class="tw:text-right">Cost</span>
        <span class="tw:text-right">Took</span>
      </div>
      {queries.map((query) => {
        const isOn = query.id === picked;
        if (hrefFor) {
          return (
            <a key={query.id} class={QUERY_ROW} href={hrefFor(query)}>
              <QueryCells query={query} />
            </a>
          );
        }
        return (
          <button
            key={query.id}
            type="button"
            class={`${QUERY_ROW}${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            onClick={() => onPick?.(query)}
          >
            <QueryCells query={query} />
          </button>
        );
      })}
      {props.children}
    </div>
  );
}

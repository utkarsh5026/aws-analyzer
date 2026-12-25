/**
 * A table's Schema tab: the verdict on how its items look, the sample's numbers, which attributes each kind of item
 * holds (AttributeGrid) with the picked one beside it, and what to fix, beside the items by size and the largest ones, which a
 * read of more of the table finds once it's asked for.
 * The sample's size, the kind and the attribute are in the address.
 */

import { RotateCw, Search } from "lucide-preact";
import { useState } from "preact/hooks";
import type { PageTable, SchemaPage } from "../../api/dynamodb";
import { CopyButton } from "../../blocks/actions";
import { countWords } from "../../lib/apiPage";
import { humanSize } from "../../lib/progress";
import type { Route } from "../../lib/route";
import { itemsRoute, NO_QUERY, tableLabelFor, tablePageForAction, unitsWords } from "../../lib/tablePage";
import {
  ATTRIBUTE_SORTS,
  type AttributeFilter,
  isMixed,
  kindRoute,
  oddItemLinks,
  type SchemaView,
  sampleSizes,
  sampleWords,
  schemaAddress,
  schemaRoute,
  schemaViewOf,
  shownAttributes,
  sortCounts,
} from "../../lib/tableSchema";
import { Icon } from "../Icon";
import { B_NOTE, CHIP, GHOST, LABEL, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { Counted, Fixes, STRIP, Stat, type VerdictLink, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { AttributeGrid } from "./AttributeGrid";
import { AttributePanel } from "./AttributePanel";
import { Reaches, ReadOutcome } from "./DeepRead";
import { useTableRead } from "./useTableRead";

const PERCENT = 100;
const LARGE_ITEM_BYTES = 300 * 1024;
const LEAST_LISTED_BYTES = 1024;
const LEAST_BAR = 1.5;
const SMALL_COST = 0.01;
const EVERYTHING: AttributeFilter = { text: "", sort: "all" };
const SEARCH = [
  "tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-muted tw:focus-within:border-accent tw:[&_input]:w-44 tw:[&_input]:p-0 tw:[&_input]:border-0",
  "tw:[&_input]:bg-transparent tw:[&_input]:text-ink tw:[&_input]:[font:inherit] tw:[&_input]:text-[.84rem]",
  "tw:[&_input]:[outline:none]",
].join(" ");

/** The verdict's button: the items that make it a warning, when one link finds them. */
function verdictLinks(table: string, page: SchemaPage): VerdictLink[] {
  const mixed = page.attributes.find(isMixed);
  const [odd] = mixed ? oddItemLinks(table, mixed, page.kinds) : [];
  if (odd) return [{ label: "See the odd items", href: odd.href, isPrimary: true }];
  const [largest] = page.largest;
  if (page.verdict.tone === "warn" && largest)
    return [{ label: "Open the largest", href: itemsRoute(table, NO_QUERY, largest.key), isPrimary: true }];
  return [];
}

interface ReadingBarProps {
  page: SchemaPage;
  view: SchemaView;
  isReading: boolean;
  onSample: (sample: number) => void;
  onRead: () => void;
}

function ReadingBar({ page, view, isReading, onSample, onRead }: ReadingBarProps) {
  const dollars = page.cost && page.cost >= SMALL_COST ? ` ($${page.cost.toFixed(2)})` : "";
  return (
    <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
      <span class={`${QUIET} aa-ddb-sampled`} role="status">
        {`${sampleWords(page)} · ${unitsWords(page.read_units)} read units${dollars}`}
      </span>
      <span class="tw:ml-auto tw:text-muted tw:text-[.82rem]">Sample</span>
      <fieldset class={SEG} aria-label="How many items to sample">
        {sampleSizes(view.sample).map((size) => (
          <button
            key={size}
            type="button"
            class={size === view.sample ? "aa-on" : ""}
            aria-pressed={size === view.sample}
            onClick={() => onSample(size)}
          >
            {size.toLocaleString("en-US")}
          </button>
        ))}
      </fieldset>
      <CopyButton text={page.call} label="Copy as cell" />
      <button type="button" class={GHOST} disabled={isReading} onClick={onRead}>
        <Icon of={RotateCw} />
        {isReading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Strip({ page }: { page: SchemaPage }) {
  const top = page.attributes.filter((attribute) => attribute.depth === 0).length;
  const fields = page.attributes_total - top;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {page.kinds.length > 1 ? (
        <Stat label="Kinds of item">
          <dd>
            <Counted value={page.kinds.length} format={whole} />
            <small>by their keys</small>
          </dd>
        </Stat>
      ) : null}
      <Stat label="Attributes">
        <dd>
          <Counted value={top} format={whole} />
          {fields ? <small>{`and ${countWords(fields)} inside maps`}</small> : null}
        </dd>
      </Stat>
      <Stat label="Average item">
        <dd>
          <Counted value={page.average_size} format={humanSize} />
        </dd>
      </Stat>
      <Stat label="Largest item" tone={page.largest_size >= LARGE_ITEM_BYTES ? "warn" : ""}>
        <dd>
          <Counted value={page.largest_size} format={humanSize} />
          <small>limit 400 KB</small>
        </dd>
      </Stat>
    </dl>
  );
}

interface FilterBarProps {
  page: SchemaPage;
  filter: AttributeFilter;
  onFilter: (filter: AttributeFilter) => void;
}

function FilterBar({ page, filter, onFilter }: FilterBarProps) {
  const counts = sortCounts(page);
  return (
    <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2">
      <label class={SEARCH}>
        <Icon of={Search} size={14} />
        <input
          type="search"
          placeholder="Find an attribute"
          aria-label="Find an attribute"
          value={filter.text}
          onInput={(event) => onFilter({ ...filter, text: event.currentTarget.value })}
        />
      </label>
      {ATTRIBUTE_SORTS.filter((sort) => sort.key === "all" || counts[sort.key]).map((sort) => (
        <button
          key={sort.key}
          type="button"
          class={`${CHIP} tw:font-sans${filter.sort === sort.key ? " aa-on" : ""}`}
          aria-pressed={filter.sort === sort.key}
          title={sort.about}
          onClick={() => onFilter({ ...filter, sort: sort.key })}
        >
          {`${sort.label} ${counts[sort.key].toLocaleString("en-US")}`}
        </button>
      ))}
    </div>
  );
}

function KindNote({ table, page, kind }: { table: string; page: SchemaPage; kind: string }) {
  const picked = page.kinds.find((each) => each.label === kind);
  if (!picked) return null;
  const href = kindRoute(table, picked);
  return (
    <p class="aa-ddb-kind-note tw:mt-0 tw:mb-2 tw:text-muted tw:text-[.84rem]">
      {`Only what ${picked.label} items hold. ${humanSize(picked.size / Math.max(1, picked.items))} each on average. `}
      {href ? <a href={href}>See these items</a> : null}
    </p>
  );
}

interface AttributesProps {
  table: PageTable;
  page: SchemaPage;
  view: SchemaView;
}

function Attributes({ table, page, view }: AttributesProps) {
  const [filter, setFilter] = useState(EVERYTHING);
  const open = page.attributes.find((attribute) => attribute.path === view.attribute);
  const attributes = shownAttributes(page, view.kind, filter);
  const show = (changed: Partial<SchemaView>) => {
    location.hash = schemaRoute(table.name, { ...view, ...changed });
  };
  const left = page.attributes_total - page.attributes.length;
  return (
    <div class={`tw:grid tw:gap-4 tw:items-start ${open ? "tw:grid-cols-[minmax(0,1fr)_340px]" : "tw:grid-cols-1"}`}>
      <section class={`${OV_PANEL} ${OV_ENTER} tw:min-w-0`} style={{ "--aa-step": 2 }} aria-label="Attributes">
        <div class={OV_PANEL_HEAD}>
          <h2>{page.kinds.length > 1 ? "What each kind of item holds" : "What each item holds"}</h2>
          <span>click an attribute for its values</span>
        </div>
        <FilterBar page={page} filter={filter} onFilter={setFilter} />
        <KindNote table={table.name} page={page} kind={view.kind} />
        {attributes.length ? (
          <AttributeGrid
            page={page}
            attributes={attributes}
            kind={view.kind}
            open={open?.path ?? ""}
            onKind={(kind) => show({ kind })}
            onOpen={(attribute) => show({ attribute })}
          />
        ) : (
          <p class={QUIET}>No attribute matches. Clear the search, or pick All.</p>
        )}
        {left > 0 ? <p class={QUIET}>{`${left.toLocaleString("en-US")} more attributes aren't listed here.`}</p> : null}
      </section>
      {open ? (
        <AttributePanel
          key={open.path}
          table={table}
          page={page}
          attribute={open}
          onClose={() => show({ attribute: "" })}
        />
      ) : null}
    </div>
  );
}

function Sizes({ page }: { page: SchemaPage }) {
  const most = Math.max(1, ...page.sizes.map((band) => band.items));
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="Items by size">
      <div class={OV_PANEL_HEAD}>
        <h2>Items by size</h2>
        <span>each 4 KB read is a unit</span>
      </div>
      <dl class="tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-x-2.5 tw:gap-y-1.5 tw:items-center tw:m-0 tw:text-[.8rem]">
        {page.sizes.map((band) => (
          <div key={band.label} class="tw:contents">
            <dt class="tw:text-muted tw:whitespace-nowrap">{band.label}</dt>
            <dd class="tw:m-0 tw:h-2.5" aria-hidden="true">
              {band.items ? (
                <i
                  class="tw:block tw:h-full tw:rounded-[3px] tw:bg-accent tw:[transform-origin:left] tw:motion-safe:[animation:aa-grow-right_1s_cubic-bezier(.2,.7,.2,1)_.4s_both]"
                  style={{ width: `${Math.max(LEAST_BAR, (PERCENT * band.items) / most)}%` }}
                />
              ) : null}
            </dd>
            <dd class="tw:m-0 tw:text-right">{band.items ? band.items.toLocaleString("en-US") : "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The largest items: the sample's, but for small ones, which say nothing, and those a read of more of the table finds
 * once it's asked for.
 */
function Largest({ table, page }: { table: PageTable; page: SchemaPage }) {
  const read = useTableRead();
  const { found } = read;
  const items = (found?.largest ?? page.largest).filter((item) => item.size >= LEAST_LISTED_BYTES);
  const from = page.is_whole || found?.is_whole ? "" : "of the sample";
  return (
    <section class={`${OV_PANEL} aa-ddb-largest ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Largest items">
      <div class={OV_PANEL_HEAD}>
        <h2>Largest items</h2>
        <span>{found && !found.is_whole ? "of those read" : from}</span>
      </div>
      {items.length ? (
        <ol class="tw:m-0 tw:p-0 tw:list-none tw:text-[.8rem]">
          {items.map((item) => (
            <li
              key={item.key}
              class="tw:flex tw:justify-between tw:gap-3 tw:py-1 tw:[&+&]:border-t tw:[&+&]:border-line"
            >
              <a class="tw:font-mono tw:truncate" href={itemsRoute(table.name, NO_QUERY, item.key)} title={item.name}>
                {item.name}
              </a>
              <span class="tw:whitespace-nowrap">{humanSize(item.size)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p class={`${QUIET} tw:m-0`}>All under 1 KB.</p>
      )}
      {page.is_whole ? null : (
        <div class="tw:flex tw:flex-col tw:gap-2 tw:mt-3">
          <ReadOutcome read={read} />
          <span class={LABEL}>Look through more</span>
          <Reaches
            table={table}
            read={read}
            onPick={(reach) => read.start({ kind: "largest", table: table.name, limit: reach.limit })}
          />
        </div>
      )}
    </section>
  );
}

function SchemaBody({ table, page, view, offered }: AttributesProps & { offered: Set<string> }) {
  return (
    <>
      <Strip page={page} />
      <Attributes table={table} page={page} view={view} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: every check passed."
          pageFor={tablePageForAction}
          labelFor={tableLabelFor}
          offered={offered}
        />
        <div class="tw:flex tw:flex-col tw:gap-4">
          <Sizes page={page} />
          <Largest table={table} page={page} />
        </div>
      </div>
    </>
  );
}

interface SchemaTabProps {
  table: PageTable;
  route: Route;
  offered: Set<string>;
}

/** The Schema tab of a table, showing what `route` asks for. */
export function SchemaTab({ table, route, offered }: SchemaTabProps) {
  const { name } = table;
  const view = schemaViewOf(route.args);
  const read = useRead<SchemaPage>(schemaAddress(name, view.sample));
  const page = read.data;
  const pickSample = (sample: number) => {
    location.hash = schemaRoute(name, { ...view, sample });
  };
  if (!page)
    return (
      <>
        {read.error ? <Trouble>{`Couldn't read ${name}'s items: ${read.error}`}</Trouble> : null}
        {read.reading ? (
          <Waiting service="dynamodb">{`Reading ${view.sample.toLocaleString("en-US")} items spread across it…`}</Waiting>
        ) : null}
      </>
    );
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={verdictLinks(name, page)} />
      <ReadingBar page={page} view={view} isReading={read.reading} onSample={pickSample} onRead={read.readAgain} />
      {page.sampled ? (
        <SchemaBody table={table} page={page} view={view} offered={offered} />
      ) : (
        <Nothing>
          <p class={B_NOTE}>Once the table holds items, their attributes, types and sizes show here.</p>
        </Nothing>
      )}
    </>
  );
}

/**
 * The Indexes tab of an OpenSearch store's page: its indexes down the left, and the one picked beside them: its verdict,
 * its vector fields and the memory they need, the fields a filter can use as the filter boxes take them, a k-NN search as
 * Python to copy, what to fix, its mapping and its settings. The index picked is in the address.
 */

import type { FilterField, IndexPage, PageIndex, PageVector, StorePage } from "../../api/opensearch";
import { CopyButton } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import { countWords } from "../../lib/apiPage";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import {
  documentsPage,
  INDEXES_TAB,
  indexAddress,
  indexOf,
  searchPage,
  storeLabelFor,
  storePage,
  storePageForAction,
} from "../../lib/storePage";
import { B_PRE, B_WRAP, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Fixes, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { IndexPill, NoIndex, SETTINGS } from "./parts";

const LINE = [
  "aa-os-line tw:block tw:py-2.5 tw:px-3 tw:rounded-lg tw:[&]:no-underline tw:[&]:text-ink tw:hover:bg-paper",
  "tw:[&.aa-on]:bg-paper-2 tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)]",
].join(" ");
const FIELD_ROW = [
  "tw:grid tw:grid-cols-[minmax(0,1fr)_9em_minmax(0,1.2fr)] tw:gap-x-4 tw:items-center tw:py-1.5 tw:text-[.84rem]",
  "tw:[&+&]:border-t tw:[&+&]:border-line",
].join(" ");
const FOLD = "tw:[&_summary]:cursor-pointer tw:[&_summary]:font-semibold tw:[&_summary]:text-[.92rem]";
const OPEN_LEVELS = 2;

type TreeValue = Parameters<typeof JsonTree>[0]["value"];

interface TabProps {
  page: StorePage;
  args: Record<string, string>;
  name: string;
  offered: Set<string>;
}

function Line({ name, index, isOn }: { name: string; index: PageIndex; isOn: boolean }) {
  const held = [
    index.documents === null ? "" : `${countWords(index.documents)} documents`,
    index.size_bytes === null ? "" : humanSize(index.size_bytes),
  ];
  return (
    <li>
      <a
        class={`${LINE}${isOn ? " aa-on" : ""}`}
        href={storePage(name, INDEXES_TAB, { index: index.name })}
        aria-current={isOn ? "true" : undefined}
      >
        <strong class="tw:block tw:font-mono tw:text-[.84rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
          {index.name}
        </strong>
        <span class="tw:block tw:my-0.5 tw:text-muted tw:text-[.78rem]">{held.filter(Boolean).join(" · ")}</span>
        <IndexPill index={index} />
      </a>
    </li>
  );
}

function VectorCard({ vector }: { vector: PageVector }) {
  const rows = [
    ["Dimensions", vector.dimension === null ? "not known" : vector.dimension.toLocaleString("en-US")],
    ["Search method", vector.engine],
    ["Compared by", vector.similarity],
    ["Graph settings", vector.graph],
    ["Compression", vector.compression],
    ["Documents with it", vector.documents === null ? "not counted" : vector.documents.toLocaleString("en-US")],
    ["Memory, every copy", vector.memory === null ? "not known" : `${humanSize(vector.memory)}, estimate`],
  ];
  if (vector.nested_in) rows.push(["Nested in", vector.nested_in]);
  return (
    <div class="aa-os-vector tw:[&+&]:mt-4 tw:[&+&]:pt-4 tw:[&+&]:border-t tw:[&+&]:border-line">
      <h3 class="tw:mt-0 tw:mb-1 tw:font-mono tw:text-[.88rem]">{vector.path}</h3>
      <dl class={SETTINGS}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {vector.score_meaning ? (
        <p class="tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.8rem]">{`How to read a score: ${vector.score_meaning}.`}</p>
      ) : null}
    </div>
  );
}

function Vectors({ detail }: { detail: IndexPage }) {
  if (!detail.vectors.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Vector fields">
      <div class={OV_PANEL_HEAD}>
        <h2>{detail.vectors.length === 1 ? "Its vector field" : `Its ${detail.vectors.length} vector fields`}</h2>
        <span>{`shards: ${detail.shards}`}</span>
      </div>
      {detail.vectors.map((vector) => (
        <VectorCard key={vector.path} vector={vector} />
      ))}
    </section>
  );
}

function FilterRow({ field }: { field: FilterField }) {
  return (
    <li class={FIELD_ROW}>
      <code class="tw:[overflow-wrap:anywhere]">{field.path}</code>
      <span class="tw:text-muted">{field.has_exact ? `${field.kind}, or exact` : field.kind}</span>
      <code class="tw:text-[.8rem] tw:[overflow-wrap:anywhere]">{field.example}</code>
    </li>
  );
}

function Filters({ fields }: { fields: FilterField[] }) {
  if (!fields.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Fields to filter on">
      <div class={OV_PANEL_HEAD}>
        <h2>Fields to filter on</h2>
        <span>as the filter boxes take them</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {fields.map((field) => (
          <FilterRow key={field.path} field={field} />
        ))}
      </ul>
    </section>
  );
}

function Query({ query }: { query: string }) {
  if (!query) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="A search to copy">
      <div class={OV_PANEL_HEAD}>
        <h2>Search it from Python</h2>
        <CopyButton text={query} label="Copy" />
      </div>
      <div class={B_PRE}>
        <pre class={B_WRAP}>{query}</pre>
      </div>
    </section>
  );
}

function Raw({ detail }: { detail: IndexPage }) {
  return (
    <section class={`${OV_PANEL} ${FOLD} tw:flex tw:flex-col tw:gap-3`} aria-label="Mapping and settings">
      <details>
        <summary>Mapping</summary>
        <JsonTree value={detail.mapping as TreeValue} openLevels={OPEN_LEVELS} />
      </details>
      {detail.settings.length ? (
        <details>
          <summary>Settings</summary>
          <dl class={SETTINGS}>
            {detail.settings.map((setting) => (
              <div key={setting.label}>
                <dt>{setting.label}</dt>
                <dd>{setting.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </section>
  );
}

function Detail({ name, detail, offered }: { name: string; detail: IndexPage; offered: Set<string> }) {
  const { index } = detail;
  const links = [{ label: "Documents", href: documentsPage(name, index.name), isPrimary: !detail.vectors.length }];
  if (detail.vectors.length) links.push({ label: "Search it", href: searchPage(name, index.name), isPrimary: true });
  return (
    <>
      <VerdictPanel verdict={detail.verdict} asks={asksOf(detail.answers)} findings={detail.findings} links={links} />
      {detail.notes.map((note) => (
        <p key={note} class={`${QUIET} tw:m-0`}>
          {note}
        </p>
      ))}
      <Vectors detail={detail} />
      <Filters fields={detail.filters} />
      <Query query={detail.query} />
      <Fixes
        findings={detail.findings}
        passing={[]}
        empty="Nothing to fix in how it's set up."
        pageFor={(action) => storePageForAction(action, { store: name, index: index.name })}
        labelFor={storeLabelFor}
        offered={offered}
      />
      <Raw detail={detail} />
    </>
  );
}

/** The Indexes tab: the list, and the index picked beside it. */
export function IndexesTab({ page, args, name, offered }: TabProps) {
  const picked = indexOf(page.indexes, args);
  const read = useRead<IndexPage>(picked ? indexAddress(name, picked) : null);
  if (!picked) return <NoIndex page={page} />;
  return (
    <div class="aa-os-split tw:grid tw:grid-cols-[280px_minmax(0,1fr)] tw:gap-5 tw:items-start">
      <nav class={`${OV_PANEL} tw:[&]:p-2 tw:sticky tw:top-4`} aria-label="Indexes">
        <ul class="tw:m-0 tw:p-0 tw:list-none tw:max-h-[70vh] tw:overflow-y-auto">
          {page.indexes.map((index) => (
            <Line key={index.name} name={name} index={index} isOn={index.name === picked} />
          ))}
        </ul>
      </nav>
      <div class="aa-os-detail tw:flex tw:flex-col tw:gap-4 tw:min-w-0">
        {read.error ? <Trouble>{read.error}</Trouble> : null}
        {!read.data && read.reading ? <Waiting service="opensearch">{`Reading ${picked}…`}</Waiting> : null}
        {read.data ? <Detail key={picked} name={name} detail={read.data} offered={offered} /> : null}
      </div>
    </div>
  );
}

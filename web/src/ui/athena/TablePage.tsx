/**
 * A Glue Data Catalog table's page (`#/athena/@glue_table/sales.orders`, GET /api/athena/tables/<name>): whether
 * queries get rows from it, in one sentence, its size, files, partitions and what its queries cost in one strip, what
 * to fix, its columns and newest partitions, the queries that read it, and SQL to copy that reads it cheaply.
 */

import { FolderOpen } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import type { GlueTablePage, TableColumn } from "../../api/athena";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import {
  athenaAddress,
  athenaLabelFor,
  athenaPage,
  athenaPageForAction,
  athenaWindow,
  glueTablePage,
  QUERIES_TAB,
  TABLES_TAB,
  windowOptions,
} from "../../lib/athenaPage";
import { browseRoute } from "../../lib/folder";
import { monthlyMoney } from "../../lib/functionList";
import { humanSize } from "../../lib/progress";
import type { Route } from "../../lib/route";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETITLE, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { BUTTON, Counted, Fixes, GROUP, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Controls, useAthenaActions } from "./AthenaTabPage";
import { FACTS, Pill, QueryList, SearchBox, SqlBlock } from "./parts";

const MOST_WITHOUT_SEARCH = 12;
const QUERIES_SHOWN = 12;
const COLUMN = [
  "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-3 tw:py-1.5 tw:border-t tw:border-line",
  "tw:text-[.8rem] tw:font-mono",
].join(" ");

interface BodyProps {
  page: GlueTablePage;
  options: Record<string, string>;
}

function SizeStat({ page }: { page: GlueTablePage }) {
  const { table } = page;
  return (
    <Stat label="Data">
      <dd>
        {`${table.complete ? "" : "over "}${humanSize(table.size)}`}
        <small>{`${whole(table.files)} files of ${table.format}`}</small>
      </dd>
    </Stat>
  );
}

function Strip({ page }: { page: GlueTablePage }) {
  const { table } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {table.is_view ? null : <SizeStat page={page} />}
      {table.is_view ? null : (
        <Stat label="Partitions" tone={table.keys.length && table.partitions === 0 && !table.projected ? "bad" : ""}>
          <dd>
            {table.projected ? "—" : table.keys.length ? whole(table.partitions ?? 0) : "None"}
            <small>
              {table.projected
                ? "worked out by projection"
                : table.keys.length
                  ? `by ${table.keys.map((key) => key.name).join(", ")}`
                  : "every query reads it all"}
            </small>
          </dd>
        </Stat>
      )}
      <Stat label="Queries that read it" tone={page.failed ? "warn" : ""}>
        <dd>
          <Counted value={page.query_count} format={whole} />
          <small>{page.failed ? `${page.failed} failed` : ""}</small>
        </dd>
      </Stat>
      <Stat label="They cost">
        <dd>
          <Counted value={page.cost} format={monthlyMoney} />
          <small>{`${humanSize(page.scanned)} scanned`}</small>
        </dd>
      </Stat>
      {table.is_view ? null : (
        <Stat label="Reading all of it">
          <dd>
            {monthlyMoney(page.full_scan_cost)}
            <small>a query with no filter</small>
          </dd>
        </Stat>
      )}
    </dl>
  );
}

function ColumnLine({ column, isKey }: { column: TableColumn; isKey: boolean }) {
  return (
    <div class={COLUMN}>
      <span class="tw:[overflow-wrap:anywhere]">
        {column.name}
        {isKey ? (
          <span class="tw:ml-2 tw:font-sans">
            <Pill label="partition" tone="live" />
          </span>
        ) : null}
      </span>
      <span class="tw:text-muted tw:[overflow-wrap:anywhere]">
        {column.type}
        {column.comment ? <small class="tw:block tw:font-sans">{column.comment}</small> : null}
      </span>
    </div>
  );
}

function Columns({ page }: { page: GlueTablePage }) {
  const { columns, keys } = page.table;
  const [text, setText] = useState("");
  const isWanted = (column: TableColumn) => `${column.name} ${column.type}`.toLowerCase().includes(text.toLowerCase());
  return (
    <section class={`${PANEL} aa-at-columns ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Columns">
      <div class={PANEL_HEAD}>
        <h2>Columns</h2>
        <span>{columns.length + keys.length}</span>
      </div>
      {columns.length > MOST_WITHOUT_SEARCH ? (
        <p class="tw:flex tw:mt-0">
          <SearchBox value={text} label="Search a column…" onType={setText} />
        </p>
      ) : null}
      <div class="tw:max-h-[420px] tw:overflow-auto">
        {keys.filter(isWanted).map((column) => (
          <ColumnLine key={`key ${column.name}`} column={column} isKey />
        ))}
        {columns.filter(isWanted).map((column) => (
          <ColumnLine key={column.name} column={column} isKey={false} />
        ))}
      </div>
    </section>
  );
}

function WhereItLives({ page }: { page: GlueTablePage }) {
  const { table } = page;
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="Where it lives">
      <div class={PANEL_HEAD}>
        <h2>Where it lives</h2>
        {table.location.startsWith("s3://") ? (
          <a class="tw:inline-flex tw:items-center tw:gap-1.5" href={browseRoute({ uri: table.location })}>
            <Icon of={FolderOpen} size={13} />
            Browse its files
          </a>
        ) : null}
      </div>
      <dl class={FACTS}>
        <dt>Folder</dt>
        <dd class="tw:font-mono tw:text-[.78rem]">{table.location || "—"}</dd>
        <dt>Newest file</dt>
        <dd>{changedAgo(table.newest_file) || "—"}</dd>
        <dt>Definition</dt>
        <dd>{`made ${changedAgo(table.created) || "—"}, changed ${changedAgo(table.updated) || "—"}`}</dd>
        {table.newest_partitions.length ? (
          <>
            <dt>Last partitions</dt>
            <dd class="tw:font-mono tw:text-[.78rem]">
              {table.newest_partitions.map((values) => (
                <span key={values.join("/")} class="tw:block">
                  {values.map((value, index) => `${table.keys[index]?.name ?? ""}=${value}`).join("/")}
                </span>
              ))}
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

function SqlToCopy({ page }: { page: GlueTablePage }) {
  if (!page.snippets.length && !page.table.view_sql) return null;
  return (
    <section class={`${PANEL} aa-at-snippets ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="SQL to copy">
      <div class={PANEL_HEAD}>
        <h2>SQL to copy</h2>
      </div>
      {page.snippets.map((snippet) => (
        <div key={snippet.title} class="tw:[&+&]:mt-4">
          <h4 class={`${GROUP} tw:mt-0`}>{snippet.title}</h4>
          <SqlBlock sql={snippet.sql} />
        </div>
      ))}
      {page.table.view_sql ? (
        <div class="tw:mt-4">
          <h4 class={`${GROUP} tw:mt-0`}>What the view runs</h4>
          <SqlBlock sql={page.table.view_sql} />
        </div>
      ) : null}
    </section>
  );
}

function Readers({ page, options }: BodyProps) {
  return (
    <section class={OV_ENTER} style={{ "--aa-step": 6 }} aria-label="The queries that read it">
      <h2 class={GROUP}>The queries that read it</h2>
      {page.queries.length ? (
        <QueryList
          queries={page.queries.slice(0, QUERIES_SHOWN)}
          hrefFor={(query) => athenaPage(QUERIES_TAB, { ...options, query: query.id })}
        />
      ) : (
        <p class={QUIET}>None in this window.</p>
      )}
      {page.query_count > QUERIES_SHOWN ? (
        <p>
          <a href={athenaPage(QUERIES_TAB, { ...options, q: page.table.name })}>{`See all ${page.query_count}`}</a>
        </p>
      ) : null}
    </section>
  );
}

function Body({ page, options, offered }: BodyProps & { offered: Set<string> }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={[]} />
      <Strip page={page} />
      {page.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-info`}>
          {note}
        </p>
      ))}
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_380px] tw:gap-5 tw:items-start tw:mt-1">
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          <Fixes
            findings={page.findings}
            passing={page.passing}
            empty="Nothing to fix in this table."
            pageFor={(action) => athenaPageForAction(action, options)}
            labelFor={athenaLabelFor}
            offered={offered}
          />
          <SqlToCopy page={page} />
          <Readers page={page} options={options} />
        </div>
        <div class="tw:flex tw:flex-col tw:gap-3.5 tw:min-w-0">
          <Columns page={page} />
          {page.table.is_view ? null : <WhereItLives page={page} />}
        </div>
      </div>
      <p class={QUIET}>{page.prices}</p>
    </>
  );
}

/** The page of the catalog table `route` names. */
export function TablePage({ service, route }: { service: Service; route: Route }) {
  const { name, args } = route;
  const { since = "", until = "" } = args;
  const [readings, setReadings] = useState(0);
  const window = useMemo(() => athenaWindow({ since, until }, new Date()), [since, until]);
  const options = windowOptions(window);
  const base = useMemo(() => athenaAddress(`tables/${encodeURIComponent(name)}`, window, new Date()), [name, window]);
  const read = useRead<GlueTablePage>(readings ? `${base}&n=${readings}` : base);
  const page = read.data;
  const actions = useAthenaActions(service, options);
  return (
    <ActionsContext.Provider value={actions}>
      <div class={`${HEAD} aa-pagehead`}>
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {" › "}
          <a href={athenaPage(TABLES_TAB, options)}>{service.title}</a>
          {" › Tables"}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          {name}
          {page ? <RegionTag code={page.region} /> : null}
          <button
            class={GHOST}
            type="button"
            title="Copy the call that shows this in a notebook cell"
            onClick={() => copyText(`ui.table_info('${name}')`)}
          >
            Copy as cell
          </button>
          <a class={BUTTON} href={athenaPage(TABLES_TAB, options)}>
            All tables
          </a>
        </h1>
      </div>
      <div class={`${OV} aa-at aa-at-tablepage`}>
        <Controls
          window={window}
          onPick={(picked) => {
            location.hash = glueTablePage(name, windowOptions(picked));
          }}
          readAt={page?.read_at ?? ""}
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="athena">Reading the table, its folder and the queries that read it…</Waiting>
        ) : null}
        {page ? <Body key={page.read_at} page={page} options={options} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

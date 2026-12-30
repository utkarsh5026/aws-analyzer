/**
 * The Queries tab: every query of the window as a line, kept by what's typed, a chip and the workgroup and database
 * menus, beside the one picked whole (GET /api/athena/query/<id>): how it ended, what it read and cost, its SQL, why
 * it failed and what to do, the rows it saved (read back, never run again), its tables, and the Python that runs it.
 * The query picked is in the address (query=).
 */

import { X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { AthenaPage, ListedQuery, QueryPage, SavedRows } from "../../api/athena";
import { CopyButton } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import {
  ATHENA,
  athenaPage,
  chipCounts,
  filterQueries,
  glueTablePage,
  QUERIES_TAB,
  QUERY_CHIPS,
  type QueryFilter,
  queryFilterOf,
  stateWords,
  valuesOf,
} from "../../lib/athenaPage";
import { monthlyMoney } from "../../lib/functionList";
import { secondsWords } from "../../lib/machinePage";
import { humanSize } from "../../lib/progress";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { CountMenu } from "../CountMenu";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, QUIET } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { GROUP } from "../overview/Parts";
import { useRead } from "../useRead";
import { Chips, FACTS, FindingBox, Pill, PythonFor, QueryList, SearchBox, SqlBlock } from "./parts";

const SHOWN_AT_FIRST = 80;
const ROW = "tw:grid tw:grid-cols-[minmax(0,1fr)_420px] tw:gap-4.5 tw:items-start";
const RESULTS = [
  "aa-at-results tw:w-full tw:border-collapse tw:text-[.78rem] tw:font-mono tw:[&_th]:text-left tw:[&_th]:py-1",
  "tw:[&_th]:px-2 tw:[&_th]:text-muted tw:[&_th]:font-medium tw:[&_th]:bg-paper tw:[&_td]:py-1 tw:[&_td]:px-2",
  "tw:[&_td]:border-t tw:[&_td]:border-line tw:[&_td]:whitespace-nowrap",
].join(" ");

function Results({ results }: { results: SavedRows }) {
  return (
    <>
      <h4 class={`${GROUP} tw:mt-4`}>{results.truncated ? "The first rows it saved" : "What it answered"}</h4>
      <div class="tw:border tw:border-line tw:rounded-lg tw:overflow-auto tw:max-h-[260px]">
        <table class={RESULTS}>
          <thead>
            <tr>
              {results.columns.map((column, index) => (
                <th key={index} title={results.types[index]}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.rows.map((row, index) => (
              <tr key={index}>
                {row.map((value, at) => (
                  <td key={at}>{value ?? <em class="tw:text-muted">null</em>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Facts({ whole, query, window }: { whole: QueryPage; query: ListedQuery; window: Record<string, string> }) {
  const rows = (count: number | null) => (count === null ? "—" : count.toLocaleString("en-US"));
  return (
    <dl class={`${FACTS} tw:mt-4`}>
      {query.tables.length ? (
        <>
          <dt>Reads</dt>
          <dd class="tw:font-mono tw:text-[.78rem]">
            {query.tables.map((table, index) => (
              <span key={table}>
                {index ? ", " : ""}
                <a href={glueTablePage(table, window)}>{table}</a>
              </span>
            ))}
          </dd>
        </>
      ) : null}
      <dt>Workgroup</dt>
      <dd>{`${query.workgroup}${query.database ? ` · database ${query.database}` : ""}`}</dd>
      <dt>Time</dt>
      <dd>{`${secondsWords(query.seconds)}, after ${secondsWords(whole.queued_seconds)} in the queue`}</dd>
      <dt>Rows</dt>
      <dd>{`${rows(whole.rows_in)} read, ${rows(whole.rows_out)} returned`}</dd>
      <dt>Engine</dt>
      <dd>{whole.engine || "—"}</dd>
      {whole.output ? (
        <>
          <dt>Results in</dt>
          <dd class="tw:font-mono tw:text-[.76rem]">{whole.output}</dd>
        </>
      ) : null}
    </dl>
  );
}

function QueryDetail({ id, window }: { id: string; window: Record<string, string> }) {
  const read = useRead<QueryPage>(`api/${ATHENA}/query/${encodeURIComponent(id)}`);
  const whole = read.data;
  if (read.error) return <Trouble>{`Couldn't read the query: ${read.error}`}</Trouble>;
  if (!whole) return <p class={`${PANEL} ${QUIET}`}>Reading the query…</p>;
  const { query } = whole;
  const { label, tone } = stateWords(query.state);
  return (
    <section
      class={`${PANEL} aa-at-detail tw:sticky tw:top-3 tw:max-h-[calc(100vh-90px)] tw:overflow-auto`}
      aria-label="The query picked"
    >
      <div class={PANEL_HEAD}>
        <Pill label={label} tone={tone} />
        <span>{changedAgo(query.submitted)}</span>
      </div>
      <p class="tw:flex tw:flex-wrap tw:items-baseline tw:gap-2.5 tw:mt-0 tw:mb-3">
        <b class="tw:text-[1.6rem] tw:font-semibold tw:tracking-[-.01em]">
          {query.cost ? monthlyMoney(query.cost) : "Free"}
        </b>
        <span class="tw:text-muted tw:text-[.84rem]">
          {query.scanned ? `${humanSize(query.scanned)} scanned` : "it scanned nothing Athena bills for"}
        </span>
      </p>
      <SqlBlock sql={whole.sql} />
      {whole.error ? (
        <pre class="aa-at-error tw:mt-3 tw:mb-0 tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:font-mono tw:text-[.78rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
          {whole.error}
        </pre>
      ) : null}
      <div class="tw:flex tw:flex-col tw:gap-2 tw:mt-3">
        {whole.findings.map((finding) => (
          <FindingBox key={finding.message} finding={finding} />
        ))}
        {whole.notes.map((note) => (
          <p key={note} class={`${B_NOTE} aa-b-info`}>
            {note}
          </p>
        ))}
      </div>
      {whole.results ? <Results results={whole.results} /> : null}
      <Facts whole={whole} query={query} window={window} />
      <div class="tw:mt-4">
        <PythonFor boto3={whole.boto3} pandas={whole.pandas} />
      </div>
      <p class="tw:flex tw:items-center tw:gap-2 tw:mt-3 tw:mb-0 tw:text-muted tw:text-[.76rem] tw:font-mono">
        {query.id}
        <CopyButton text={query.id} />
      </p>
    </section>
  );
}

function Filters(props: { page: AthenaPage; filter: QueryFilter; onChange: (next: Partial<QueryFilter>) => void }) {
  const { page, filter, onChange } = props;
  const kind = filter.kind ? page.kinds[Number(filter.kind)] : undefined;
  return (
    <div class={`aa-at-filters tw:flex tw:flex-wrap tw:items-center tw:gap-2 ${OV_ENTER}`} style={{ "--aa-step": 0 }}>
      <SearchBox
        value={filter.text}
        label="Search SQL, a table, an error or a query ID…"
        onType={(text) => onChange({ text })}
      />
      <Chips
        chips={QUERY_CHIPS}
        counts={chipCounts(page.queries)}
        picked={filter.status}
        onPick={(status) => onChange({ status })}
      />
      <CountMenu
        label="Workgroup"
        value={filter.workgroup}
        options={valuesOf(page.queries.map((query) => query.workgroup))}
        onPick={(workgroup) => onChange({ workgroup })}
      />
      <CountMenu
        label="Database"
        value={filter.database}
        options={valuesOf(page.queries.map((query) => query.database))}
        onPick={(database) => onChange({ database })}
      />
      {kind ? (
        <button type="button" class={GHOST} onClick={() => onChange({ kind: "" })}>
          <Icon of={X} />
          {`Only the runs of one query (${kind.runs})`}
        </button>
      ) : null}
    </div>
  );
}

/** The Queries tab; `args` are the address's, which pick the query and start the filter. */
export function Queries(props: { page: AthenaPage; window: Record<string, string>; args: Record<string, string> }) {
  const { page, window, args } = props;
  const [filter, setFilter] = useState(() => queryFilterOf(args));
  const [shown, setShown] = useState(SHOWN_AT_FIRST);
  const kept = filterQueries(page.queries, filter);
  const picked = args.query || kept[0]?.id;
  const change = (next: Partial<QueryFilter>) => {
    const changed = { ...filter, ...next };
    setFilter(changed);
    setShown(SHOWN_AT_FIRST);
    open("", changed);
  };
  const open = (id: string, kept: QueryFilter) => {
    const { status, workgroup, database, kind, text } = kept;
    location.replace(athenaPage(QUERIES_TAB, { ...window, status, workgroup, database, kind, q: text, query: id }));
  };
  return (
    <>
      <Filters page={page} filter={filter} onChange={change} />
      <div class={`${ROW} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        {kept.length ? (
          <QueryList queries={kept.slice(0, shown)} picked={picked ?? ""} onPick={(query) => open(query.id, filter)}>
            {kept.length > shown ? (
              <p class="tw:m-0 tw:py-2.5 tw:border-t tw:border-line tw:text-center">
                <button type="button" class={GHOST} onClick={() => setShown(shown + SHOWN_AT_FIRST)}>
                  {`Show more of ${kept.length - shown}`}
                </button>
              </p>
            ) : null}
          </QueryList>
        ) : (
          <Nothing>
            {page.queries.length ? "No query matches: clear the search or pick All." : "No query ran in this window."}
          </Nothing>
        )}
        {picked ? <QueryDetail key={picked} id={picked} window={window} /> : null}
      </div>
    </>
  );
}

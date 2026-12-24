/**
 * A table's PartiQL tab: a SELECT, a box per ? in it, whether it asks by a key or reads the table, and the items it
 * finds as rows that open (GET /api/dynamodb/partiql/<table>). The statement and its values are in the address, so
 * reload, back and a link in a report run the same one. Nothing but a SELECT is sent.
 */

import { KeyRound, Play, RotateCw, ScanLine } from "lucide-preact";
import { useState } from "preact/hooks";
import type { ItemsPage, TablePage } from "../../api/dynamodb";
import { CopyButton } from "../../blocks/actions";
import {
  boxesFor,
  readingOf,
  type SqlView,
  type Starter,
  sqlAddress,
  sqlViewOf,
  startersFor,
  whyNotRun,
} from "../../lib/partiql";
import type { Route } from "../../lib/route";
import { partiqlRoute } from "../../lib/tablePage";
import { SqlText } from "../athena/parts";
import { Icon } from "../Icon";
import { B_NOTE, CHIP, GHOST, OV_PANEL, QUIET, RUN } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { ItemPanel } from "./ItemPanel";
import { Foot, ItemsGrid, readingWords, useMore } from "./ItemsGrid";

const TEXT = [
  "tw:m-0 tw:py-3 tw:px-3.5 tw:border tw:rounded-lg tw:box-border tw:w-full tw:min-h-[118px]",
  "tw:font-mono tw:text-[.86rem] tw:leading-[1.6] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[grid-area:1/1] tw:[tab-size:2]",
].join(" ");
const UNDER = `${TEXT} tw:border-line-2 tw:bg-paper tw:text-ink tw:pointer-events-none`;
const OVER = [
  `aa-ddb-sql ${TEXT} tw:border-transparent tw:bg-transparent tw:text-transparent tw:[caret-color:var(--ink)]`,
  "tw:resize-none tw:overflow-hidden tw:focus-visible:border-accent tw:focus:[outline:none]",
].join(" ");
const VALUE = [
  "aa-ddb-sql-value tw:h-8.5 tw:w-60 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page tw:text-ink",
  "tw:text-[.84rem] tw:font-mono tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
].join(" ");

/** The statement's box: what's typed is a <textarea> with clear text, over the same text in colour. */
function Editor({
  statement,
  onType,
  onRun,
}: {
  statement: string;
  onType: (text: string) => void;
  onRun: () => void;
}) {
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) onRun();
  };
  return (
    <div class="tw:grid">
      <pre class={UNDER} aria-hidden="true">
        <SqlText sql={`${statement}\n`} />
      </pre>
      <textarea
        class={OVER}
        aria-label="The SELECT to run"
        placeholder={'SELECT * FROM "table" WHERE …'}
        spellcheck={false}
        value={statement}
        onInput={(event) => onType(event.currentTarget.value)}
        onKeyDown={onKey}
      />
    </div>
  );
}

function Starters({ starters, onPick }: { starters: Starter[]; onPick: (statement: string) => void }) {
  return (
    <fieldset class="aa-ddb-starters tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
      <legend class="tw:float-left tw:mr-1.5 tw:p-0 tw:text-muted tw:text-[.82rem] tw:leading-8">Start from</legend>
      {starters.map((starter) => (
        <button key={starter.label} type="button" class={CHIP} onClick={() => onPick(starter.statement)}>
          {starter.label}
        </button>
      ))}
    </fieldset>
  );
}

interface ValuesProps {
  boxes: string[];
  onType: (values: string[]) => void;
}

function Values({ boxes, onType }: ValuesProps) {
  if (!boxes.length) return null;
  return (
    <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
      {boxes.map((value, at) => (
        <label key={at} class="tw:flex tw:items-center tw:gap-1.5 tw:text-[.8rem] tw:text-muted">
          {boxes.length > 1 ? `? ${at + 1}` : "?"}
          <input
            class={VALUE}
            aria-label={`Value ${at + 1}`}
            placeholder="value"
            value={value}
            onInput={(event) => onType(boxes.map((each, index) => (index === at ? event.currentTarget.value : each)))}
          />
        </label>
      ))}
      <span class={QUIET}>42 is a number, '42' a text</span>
    </div>
  );
}

interface FormProps {
  page: TablePage;
  view: SqlView;
  isReading: boolean;
  onRun: (statement: string, values: string[]) => void;
}

function SqlForm({ page, view, isReading, onRun }: FormProps) {
  const starters = startersFor(page.table.name, page.paths);
  const [statement, setStatement] = useState(view.statement || (starters[0]?.statement ?? ""));
  const [values, setValues] = useState(view.values);
  const boxes = boxesFor(statement, values);
  const problem = whyNotRun(statement, values);
  const reading = readingOf(statement, page.paths);
  const run = () => {
    if (!problem) onRun(statement.trim(), boxes);
  };
  const submit = (event: Event) => {
    event.preventDefault();
    run();
  };
  return (
    <form class={`${OV_PANEL} tw:flex tw:flex-col tw:gap-3`} aria-label="Your query" onSubmit={submit}>
      <Starters starters={starters} onPick={setStatement} />
      <Editor statement={statement} onType={setStatement} onRun={run} />
      <Values boxes={boxes} onType={setValues} />
      <div class="tw:flex tw:items-center tw:gap-3">
        <button type="submit" class={RUN} disabled={Boolean(problem) || isReading} title="Run it (Ctrl Enter)">
          <Icon of={Play} />
          Run
        </button>
        {problem ? <span class={QUIET}>{problem}</span> : null}
        {reading && !problem ? (
          <span
            class={`aa-ddb-how tw:inline-flex tw:items-center tw:gap-1.5 tw:text-[.84rem] ${reading.isByKey ? "tw:text-ok" : "tw:text-warn"}`}
          >
            <Icon of={reading.isByKey ? KeyRound : ScanLine} />
            {reading.words}
          </span>
        ) : null}
        <span class="tw:ml-auto" />
        <span class={QUIET}>Ctrl Enter</span>
      </div>
    </form>
  );
}

/** The PartiQL tab of `page`'s table, running what `route` says, if anything. */
export function SqlTab({ page, route }: { page: TablePage; route: Route }) {
  const { name, ttl_attribute: ttlAttribute } = page.table;
  const view = sqlViewOf(route.args);
  const { statement, values, item: open } = view;
  const asked = statement && !whyNotRun(statement, values) ? sqlAddress(name, statement, values) : null;
  const first = useRead<ItemsPage>(asked);
  const more = useMore((start) => sqlAddress(name, statement, values, start), asked ?? "", first.data);
  const pages = first.data ? [first.data, ...more.pages] : [];
  const last = pages.at(-1);
  const hasRows = pages.some((each) => each.rows.length > 0);

  const run = (next: string, nextValues: string[]) => {
    if (sqlAddress(name, next, nextValues) === asked) first.readAgain();
    else location.hash = partiqlRoute(name, next, nextValues);
  };
  const show = (key: string) => {
    location.hash = partiqlRoute(name, statement, values, key === open ? "" : key);
  };
  return (
    <>
      <SqlForm key={asked ?? "new"} page={page} view={view} isReading={first.reading} onRun={run} />
      {first.error ? <Trouble>{first.error}</Trouble> : null}
      {!first.data && first.reading ? <Waiting service="dynamodb">Asking DynamoDB…</Waiting> : null}
      {first.data ? (
        <div class="aa-ddb-found tw:flex tw:flex-col tw:gap-2.5">
          <div class="tw:flex tw:items-center tw:gap-2.5">
            <span class={`${QUIET} aa-ddb-read`} role="status">
              {readingWords(pages)}
            </span>
            <span class="tw:ml-auto" />
            <CopyButton text={first.data.call} label="Copy as cell" />
            <button type="button" class={GHOST} disabled={first.reading} onClick={first.readAgain}>
              <Icon of={RotateCw} />
              Run again
            </button>
          </div>
          <div
            class={`tw:grid tw:gap-4 tw:items-start ${open ? "tw:grid-cols-[minmax(0,1fr)_400px]" : "tw:grid-cols-1"}`}
          >
            <div class="tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0">
              {hasRows ? (
                <ItemsGrid pages={pages} open={open} onOpen={show} />
              ) : (
                <p class={B_NOTE}>
                  {last?.next ? "None of the items read so far match. More items reads on." : "No item matches."}
                </p>
              )}
              <Foot more={more} last={last} />
            </div>
            {open ? (
              <ItemPanel table={name} ttlAttribute={ttlAttribute} itemKey={open} onClose={() => show("")} />
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

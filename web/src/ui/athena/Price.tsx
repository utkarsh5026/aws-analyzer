/**
 * The Price a query tab: SQL written or pasted, the database and workgroup it would run in, and what it could read and
 * cost at most (POST /api/athena/plan), worked out from the catalog and the tables' folders: the query never runs.
 * Under the verdict, each table it names with its size and whether the query filters on its partitions, then the
 * Python that runs it. `sql=` in the address starts it.
 */

import { Calculator } from "lucide-preact";
import { useState } from "preact/hooks";
import type { AthenaPage, PlannedTable, PlanPage } from "../../api/athena";
import { api } from "../../api/client";
import { ATHENA, glueTablePage, valuesOf } from "../../lib/athenaPage";
import { humanSize } from "../../lib/progress";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { CountMenu } from "../CountMenu";
import { Icon } from "../Icon";
import { B_NOTE, OV_ENTER, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { BUTTON, VerdictPanel } from "../overview/Parts";
import { FindingBox, Pill, PythonFor } from "./parts";

const EDITOR = [
  "aa-at-editor tw:block tw:w-full tw:min-h-[170px] tw:py-3 tw:px-3.5 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-paper tw:text-ink tw:font-mono tw:text-[.84rem] tw:leading-[1.6] tw:resize-y tw:box-border",
  "tw:focus:border-accent tw:focus:outline-none",
].join(" ");
const RESULT = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start";

function filterPill(table: PlannedTable) {
  if (!table.keys.length) return <Pill label="Not partitioned" tone="" />;
  return table.is_filtered ? (
    <Pill label={`Filters on ${table.keys.join(", ")}`} tone="ok" />
  ) : (
    <Pill label={`No filter on ${table.keys.join(", ")}`} tone="warn" />
  );
}

function PlannedTables({ tables }: { tables: PlannedTable[] }) {
  return (
    <ul class="tw:m-0 tw:p-0 tw:list-none">
      {tables.map((table) => (
        <li
          key={table.name}
          class="tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:py-2 tw:text-[.84rem] tw:[&+&]:border-t tw:[&+&]:border-line"
        >
          <a class="tw:font-mono" href={glueTablePage(table.name)}>
            {table.name}
          </a>
          {filterPill(table)}
          <span class="tw:ml-auto tw:text-muted">
            {table.size === null
              ? "size not read"
              : `${table.complete ? "" : "over "}${humanSize(table.size)}, ${table.format}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Plan({ plan }: { plan: PlanPage }) {
  return (
    <>
      <VerdictPanel verdict={plan.verdict} links={[]} />
      {plan.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-info`}>
          {note}
        </p>
      ))}
      <div class={`${RESULT} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <section class={PANEL} aria-label="What it reads">
          <div class={PANEL_HEAD}>
            <h2>What it reads</h2>
            <span>{plan.tables.length ? "each table's whole folder, the most it can scan" : ""}</span>
          </div>
          {plan.tables.length ? (
            <PlannedTables tables={plan.tables} />
          ) : (
            <p class={`${QUIET} tw:m-0`}>It names no table the catalog has.</p>
          )}
          <div class="tw:flex tw:flex-col tw:gap-2 tw:mt-3">
            {plan.findings.map((finding) => (
              <FindingBox key={finding.message} finding={finding} />
            ))}
          </div>
        </section>
        <section class={PANEL}>
          <PythonFor boto3={plan.boto3} pandas={plan.pandas} />
        </section>
      </div>
    </>
  );
}

/** The Price a query tab; `args` are the address's, which start the SQL and where it runs. */
export function Price({ page, args }: { page: AthenaPage; args: Record<string, string> }) {
  const [sql, setSql] = useState(args.sql ?? "");
  const [database, setDatabase] = useState(args.database ?? "");
  const [workgroup, setWorkgroup] = useState(args.workgroup ?? "");
  const [plan, setPlan] = useState<PlanPage | null>(null);
  const [error, setError] = useState("");
  const [isPricing, setPricing] = useState(false);
  const price = async () => {
    if (!sql.trim() || isPricing) return;
    setPricing(true);
    setError("");
    try {
      setPlan(await api<PlanPage>(`api/${ATHENA}/plan`, { sql, database, workgroup }));
    } catch (problem) {
      setPlan(null);
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setPricing(false);
    }
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) price();
  };
  return (
    <>
      <section class={`${PANEL} aa-at-price ${OV_ENTER}`} style={{ "--aa-step": 0 }} aria-label="Your query">
        <div class={PANEL_HEAD}>
          <h2>What would this query cost?</h2>
          <span>it's priced from the catalog and never runs</span>
        </div>
        <textarea
          class={EDITOR}
          aria-label="The SQL to price"
          placeholder="SELECT … FROM sales.orders WHERE dt = '2026-12-01'"
          spellcheck={false}
          value={sql}
          onInput={(event) => setSql((event.target as HTMLTextAreaElement).value)}
          onKeyDown={onKey}
        />
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-3">
          <CountMenu
            label="Database"
            value={database}
            options={valuesOf(page.tables.map((table) => table.database))}
            onPick={setDatabase}
            none="named in the SQL"
          />
          <CountMenu
            label="Workgroup"
            value={workgroup}
            options={page.workgroups.map((group) => ({ value: group.name, count: group.queries }))}
            onPick={setWorkgroup}
            none="primary"
          />
          <span class="tw:ml-auto" />
          <span class={QUIET}>Ctrl Enter</span>
          <button type="button" class={`${BUTTON} aa-primary`} disabled={!sql.trim() || isPricing} onClick={price}>
            <Icon of={Calculator} />
            {isPricing ? "Pricing…" : "Price it"}
          </button>
        </div>
      </section>
      {error ? <Trouble>{error}</Trouble> : null}
      {plan ? <Plan plan={plan} /> : null}
    </>
  );
}

/**
 * The Costs tab: which query makes most of the bill, what queries cost a day with the picked kind in full colour, then
 * the kinds of query (the same SQL but for its values) dearest first, beside the one picked: what its runs scan and
 * cost, how often it runs, what would make it cheaper, and its SQL. Under them, what each workgroup lets a query scan.
 * The kind picked is in the address (kind=).
 */

import type { AthenaPage, QueryKind } from "../../api/athena";
import { changedAgo } from "../../lib/ago";
import { athenaPage, COSTS_TAB, glueTablePage, pickedKind, QUERIES_TAB } from "../../lib/athenaPage";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { OV_ENTER, QUIET } from "../look";
import { Nothing } from "../nim/Said";
import { CAUSE } from "../overview/causeLook";
import { BUTTON, Counted, GROUP, GROW_RIGHT, partColour, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { DayChart } from "./DayChart";
import { limitWords } from "./Overview";
import { FACTS, FindingBox, SqlBlock, SqlText } from "./parts";

const PERCENT = 100;
const SMALLEST_SHARE = 0.01;
const LAYOUT = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start";
const GROUPS = [
  "aa-at-limits tw:w-full tw:border-collapse tw:text-[.84rem] tw:[&_th]:text-left tw:[&_th]:font-medium",
  "tw:[&_th]:text-muted tw:[&_th]:text-[.76rem] tw:[&_th]:pb-1.5 tw:[&_td]:py-2 tw:[&_td]:border-t",
  "tw:[&_td]:border-line tw:[&_td]:align-top tw:[&_:is(td,th)]:pr-4",
].join(" ");

function percent(share: number): string {
  return `${Math.round(share * PERCENT)}%`;
}

function shareWords(kind: QueryKind): string {
  return kind.share < SMALLEST_SHARE ? "<1%" : percent(kind.share);
}

function runsWords(runs: number): string {
  return runs === 1 ? "1 run" : `${runs} runs`;
}

function Strip({ page }: { page: AthenaPage }) {
  const { totals } = page;
  const unlimited = page.workgroups.filter((group) => group.limit === null && !group.error).length;
  const dearest = page.kinds[0];
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Cost">
        <dd>
          <Counted value={totals.cost ?? 0} format={monthlyMoney} />
          <small>{`${monthlyMoney(totals.monthly)} a month at this rate`}</small>
        </dd>
      </Stat>
      <Stat label="Scanned">
        <dd>
          {humanSize(totals.scanned ?? 0)}
          <small>{`by ${whole(totals.queries ?? 0)} queries`}</small>
        </dd>
      </Stat>
      <Stat label="The dearest query" tone={page.verdicts.costs?.tone === "warn" ? "warn" : ""}>
        <dd>
          {percent(dearest?.share ?? 0)}
          <small>{`of the bill, ${runsWords(dearest?.runs ?? 0)}`}</small>
        </dd>
      </Stat>
      <Stat label="Workgroups with no limit" tone={unlimited ? "warn" : ""}>
        <dd>
          {unlimited}
          <small>{`of ${page.workgroups.length}`}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function KindLine(props: { kind: QueryKind; index: number; isOn: boolean; onPick: () => void }) {
  const { kind, index, isOn, onPick } = props;
  return (
    <button
      type="button"
      class={`aa-at-kind tw:grid-cols-[minmax(0,1fr)_auto] ${CAUSE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class="tw:min-w-0">
        <span class="tw:block tw:font-mono tw:text-[.77rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          <SqlText sql={kind.sql.replace(/\s+/g, " ")} />
        </span>
        <span class="tw:block tw:h-1.5 tw:my-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
          <i
            class={`tw:block tw:h-full ${GROW_RIGHT}`}
            style={{ width: percent(kind.share), background: partColour(index) }}
          />
        </span>
        <span class="tw:block tw:text-muted tw:text-[.76rem]">
          {`${runsWords(kind.runs)} · ${humanSize(kind.scanned)} scanned${kind.failed ? ` · ${kind.failed} failed` : ""}`}
        </span>
      </span>
      <span class="tw:text-right tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
        {monthlyMoney(kind.cost)}
        <small class="tw:block tw:text-[.72rem] tw:font-normal tw:text-muted">{shareWords(kind)}</small>
      </span>
    </button>
  );
}

function KindDetail({ kind, index, window }: { kind: QueryKind; index: number; window: Record<string, string> }) {
  const perRun = kind.cost / Math.max(1, kind.runs);
  return (
    <section class={`${PANEL} aa-at-kind-detail`} aria-label="The query picked">
      <div class={PANEL_HEAD}>
        <h2>{kind.tables.length ? `Reads ${kind.tables.join(", ")}` : "The query picked"}</h2>
        <span class="tw:whitespace-nowrap">{`${monthlyMoney(perRun)} a run`}</span>
      </div>
      {kind.steps.length ? (
        <>
          <h4 class={`${GROUP} tw:mt-0`}>What would make it cheaper</h4>
          <ol class="tw:m-0 tw:mb-4 tw:pl-[18px] tw:text-[.88rem] tw:leading-[1.6] tw:[&>li+li]:mt-1">
            {kind.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      ) : null}
      <SqlBlock sql={kind.sql} />
      <dl class={`${FACTS} tw:mt-4`}>
        <dt>Runs</dt>
        <dd>{`${kind.runs}, the last ${changedAgo(kind.last) || "—"}. ${kind.schedule}`}</dd>
        <dt>Workgroups</dt>
        <dd>{kind.workgroups.join(", ") || "—"}</dd>
        {kind.tables.length ? (
          <>
            <dt>Tables</dt>
            <dd class="tw:font-mono tw:text-[.78rem]">
              {kind.tables.map((table, at) => (
                <span key={table}>
                  {at ? ", " : ""}
                  <a href={glueTablePage(table, window)}>{table}</a>
                </span>
              ))}
            </dd>
          </>
        ) : null}
      </dl>
      <p class="tw:flex tw:gap-2 tw:mt-4 tw:mb-0">
        <a class={BUTTON} href={athenaPage(QUERIES_TAB, { ...window, query: kind.last_id })}>
          Open its last run
        </a>
        <a class={BUTTON} href={athenaPage(QUERIES_TAB, { ...window, kind: String(index) })}>
          {`See all ${runsWords(kind.runs)}`}
        </a>
      </p>
    </section>
  );
}

function Limits({ page, window }: { page: AthenaPage; window: Record<string, string> }) {
  const findings = page.workgroups.flatMap((group) => group.findings);
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="What a workgroup lets a query scan">
      <div class={PANEL_HEAD}>
        <h2>What each workgroup lets a query scan</h2>
        <span>a limit stops a query that forgot its filter</span>
      </div>
      <table class={GROUPS}>
        <thead>
          <tr>
            <th>Workgroup</th>
            <th>Limit</th>
            <th>Largest scan</th>
            <th>Queries</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {page.workgroups.map((group) => (
            <tr key={group.name}>
              <td class="tw:font-mono tw:text-[.8rem]">
                <a href={athenaPage(QUERIES_TAB, { ...window, workgroup: group.name })}>{group.name}</a>
              </td>
              <td class={group.limit === null ? "tw:text-warn" : ""}>{limitWords(group)}</td>
              <td>{humanSize(group.largest)}</td>
              <td>{group.queries}</td>
              <td>{monthlyMoney(group.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="tw:flex tw:flex-col tw:gap-2 tw:mt-3">
        {findings.map((finding) => (
          <FindingBox key={finding.message} finding={finding} />
        ))}
      </div>
    </section>
  );
}

/** The Costs tab; `args` are the address's, which pick the kind of query. */
export function Costs(props: { page: AthenaPage; window: Record<string, string>; args: Record<string, string> }) {
  const { page, window, args } = props;
  const index = pickedKind(page.kinds, args.kind);
  const picked = page.kinds[index];
  const pick = (kind: number) => location.replace(athenaPage(COSTS_TAB, { ...window, kind: String(kind) }));
  const verdict = page.verdicts.costs;
  const free = page.kinds.filter((kind) => !kind.cost).length;
  if (!picked) return <Nothing>No query ran in this window, so there's nothing to pay for.</Nothing>;
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} asks={asksOf(page.answers.costs)} links={[]} /> : null}
      <Strip page={page} />
      <DayChart page={page} picked={index} />
      <div class={`${LAYOUT} ${OV_ENTER}`} style={{ "--aa-step": 3 }}>
        <section class={PANEL} aria-label="What costs most">
          <div class={PANEL_HEAD}>
            <h2>What costs most</h2>
            <span>the same SQL counts as one, whatever its values</span>
          </div>
          {page.kinds.map((kind, at) =>
            kind.cost > 0 || at === index ? (
              <KindLine key={kind.last_id} kind={kind} index={at} isOn={at === index} onPick={() => pick(at)} />
            ) : null,
          )}
          {free ? (
            <p class={`${QUIET} tw:mt-2 tw:mb-0`}>
              {`${free} more cost nothing: they failed, reused a result or only changed the catalog.`}
            </p>
          ) : null}
        </section>
        <KindDetail key={picked.last_id} kind={picked} index={index} window={window} />
      </div>
      {page.workgroups.length ? <Limits page={page} window={window} /> : null}
      <p class={QUIET}>{page.prices}</p>
    </>
  );
}

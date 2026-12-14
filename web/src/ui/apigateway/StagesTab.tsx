/**
 * The Stages tab of an API's page (GET /api/apigateway/api-tabs/stages/<api>, server/api_tabs.py): the verdict, the
 * stages side by side (a row per setting, the rows where they differ tinted, each value marked good or worth fixing),
 * what to change on each stage numbered with its command whole, what each access log records in words (and what it
 * leaves out that the Errors and Calls tabs would use), then the checks that passed. Not windowed: these are settings.
 */

import { AlertTriangle, Check, ChevronDown, Minus } from "lucide-preact";
import { useState } from "preact/hooks";
import type { StageFix, StageLog, StageValue, StagesTab as Tab } from "../../api/apiTabs";
import { apiPage } from "../../lib/apiPage";
import { Icon } from "../Icon";
import { OV_ENTER } from "../look";
import { CHEVRON, FIX, FIX_BODY, FIX_FACE, FIX_INNER, GROUP, IMPACT, RANK, VerdictPanel } from "../overview/Parts";
import {
  Command,
  MONO,
  PANEL,
  PANEL_HEAD,
  Passing,
  ReadAgain,
  type TabPlace,
  TabState,
  Unread,
  useReadings,
  useTab,
} from "./TabParts";

const GRID = [
  "aa-ag-stages tw:grid tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden",
  "tw:[&>*]:py-2.5 tw:[&>*]:px-4 tw:[&>*]:border-t tw:[&>*]:border-line tw:[&>*]:min-w-0 tw:text-[.86rem]",
  "tw:[&>.aa-differs]:[background:color-mix(in_srgb,var(--warn)_6%,var(--surface))]",
].join(" ");
const OK_SOFT = "tw:[background:color-mix(in_srgb,var(--ok)_14%,var(--surface))] tw:text-ok";
const KEY = "tw:text-muted tw:text-[.8rem] tw:font-medium";
const MARK = "tw:inline-grid tw:place-items-center tw:w-4 tw:h-4 tw:mr-1.5 tw:align-[-3px] tw:rounded-full";
const TAG = "tw:ml-2 tw:py-px tw:px-2 tw:rounded-full tw:text-[.72rem] tw:font-semibold tw:align-[1px]";
const FIELD = [
  "aa-ag-field tw:grid tw:grid-cols-[18px_minmax(0,210px)_minmax(0,1fr)] tw:gap-2.5 tw:items-baseline tw:py-1.5",
  "tw:border-t tw:border-line tw:text-[.82rem] tw:first:border-t-0",
].join(" ");

function Value({ value }: { value: StageValue }) {
  if (value.tone === "ok") {
    return (
      <span>
        <span class={`${MARK} ${OK_SOFT}`}>
          <Icon of={Check} size={11} />
        </span>
        {value.text}
      </span>
    );
  }
  if (value.tone === "warn" || value.tone === "bad") {
    const [what, ...why] = value.text.split(": ");
    return (
      <span class="tw:text-ink">
        <span class={`${MARK} tw:bg-warn-soft tw:text-warn`}>
          <Icon of={AlertTriangle} size={10} />
        </span>
        {what}
        {why.length ? (
          <small class="tw:block tw:pl-[22px] tw:text-muted tw:text-[.76rem]">{why.join(": ")}</small>
        ) : null}
      </span>
    );
  }
  return <span class="tw:text-muted">{value.text === "-" ? "—" : value.text}</span>;
}

function Grid({ tab }: { tab: Tab }) {
  const columns = `170px repeat(${tab.stages.length}, minmax(0, 1fr))`;
  const fixesOf = (stage: string) => tab.fixes.filter((fix) => fix.stage === stage).length;
  const rows = tab.rows.filter((row) => row.values.some((value) => value.text !== "-"));
  return (
    <section
      class={`${GRID} ${OV_ENTER}`}
      style={{ gridTemplateColumns: columns, "--aa-step": 1 }}
      aria-label="The stages side by side"
    >
      <span class="tw:border-t-0! tw:bg-paper" />
      {tab.stages.map((stage) => {
        const count = fixesOf(stage);
        return (
          <span key={stage} class="tw:border-t-0! tw:bg-paper">
            <b class="tw:font-mono tw:text-[.95rem]">{stage}</b>
            {stage === tab.api.stage ? <span class={`${TAG} tw:bg-paper-2 tw:text-muted`}>this page</span> : null}
            <span class={`${TAG} ${count ? "tw:bg-warn-soft tw:text-warn" : OK_SOFT}`}>
              {count ? `${count} to change` : "set up"}
            </span>
          </span>
        );
      })}
      {rows.map((row) => {
        const differs = row.differs ? "aa-differs" : "";
        return [
          <span key={`${row.setting} key`} class={`${KEY} ${differs}`}>
            {row.setting}
          </span>,
          ...row.values.map((value, index) => (
            <span key={`${row.setting} ${tab.stages[index]}`} class={differs}>
              <Value value={value} />
            </span>
          )),
        ];
      })}
    </section>
  );
}

function FixLine({ fix, rank, startsOpen }: { fix: StageFix; rank: number; startsOpen: boolean }) {
  const [isOpen, setOpen] = useState(startsOpen);
  const isFirst = fix.level === "warn";
  return (
    <li class={`${FIX} ${isFirst ? "aa-first" : "aa-later"}${isOpen ? " aa-open" : ""}`}>
      <button type="button" class={FIX_FACE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span class={RANK}>{rank}</span>
        <span class="tw:font-medium tw:text-[.92rem] tw:leading-snug">{`${fix.stage}: ${fix.title}`}</span>
        <span class={IMPACT}>{fix.stage}</span>
        <span class={CHEVRON}>
          <Icon of={ChevronDown} size={15} />
        </span>
      </button>
      <div class={FIX_BODY}>
        <div class="tw:overflow-hidden">
          <div class={FIX_INNER}>
            <p class="tw:text-muted">{fix.why}</p>
            {fix.command ? <Command text={fix.command} /> : null}
          </div>
        </div>
      </div>
    </li>
  );
}

function Fixes({ fixes }: { fixes: StageFix[] }) {
  if (!fixes.length) return null;
  return (
    <div class="tw:min-w-0">
      <h2 class={GROUP}>What to change</h2>
      <ol class="tw:flex tw:flex-col tw:gap-2 tw:m-0 tw:p-0 tw:list-none">
        {fixes.map((fix, index) => (
          <FixLine key={`${fix.stage} ${fix.title}`} fix={fix} rank={index + 1} startsOpen={index === 0} />
        ))}
      </ol>
    </div>
  );
}

function LogFields({ log, place }: { log: StageLog; place: TabPlace }) {
  const logged = log.fields.filter((field) => field.logged);
  const missing = log.fields.filter((field) => !field.logged && field.wanted);
  return (
    <section class={PANEL} aria-label={`What ${log.stage}'s access log records`}>
      <div class={PANEL_HEAD}>
        <h2>{`What ${log.stage}'s access log records`}</h2>
        <span>{`${logged.length} fields${log.is_json ? ", JSON" : ""}`}</span>
      </div>
      <p class={`tw:mt-0 tw:mb-2.5 tw:text-muted tw:break-all ${MONO}`}>{log.group}</p>
      <div>
        {logged.map((field) => (
          <div key={field.variable} class={FIELD}>
            <span class="tw:text-ok">
              <Icon of={Check} size={13} />
            </span>
            <code class={`${MONO} tw:text-muted tw:truncate`}>{field.variable}</code>
            <span>{field.words}</span>
          </div>
        ))}
        {missing.map((field) => (
          <div key={field.variable} class={FIELD}>
            <span class="tw:text-warn">
              <Icon of={Minus} size={13} />
            </span>
            <code class={`${MONO} tw:text-muted tw:truncate`}>{field.variable}</code>
            <span class="tw:text-warn">{`not logged: ${field.words}`}</span>
          </div>
        ))}
      </div>
      {missing.length ? null : (
        <p class="tw:mt-3 tw:mb-0 tw:text-[.82rem] tw:text-muted">
          {"It records everything the "}
          <a href={apiPage(place.name, "errors", log.stage)}>Errors</a>
          {" and "}
          <a href={apiPage(place.name, "calls", log.stage)}>Calls</a>
          {" tabs read."}
        </p>
      )}
    </section>
  );
}

function verdictLinks(tab: Tab, place: TabPlace) {
  const first = tab.fixes[0];
  if (!first || first.stage === tab.api.stage) return [];
  return [{ label: `Open ${first.stage}'s page`, href: apiPage(place.name, "", first.stage), isPrimary: false }];
}

function Body({ tab, place }: { tab: Tab; place: TabPlace }) {
  return (
    <>
      <VerdictPanel verdict={tab.verdict} links={verdictLinks(tab, place)} />
      <Unread errors={tab.errors} />
      <Grid tab={tab} />
      {tab.fixes.length || tab.logs.length ? (
        <div
          class={`tw:grid tw:gap-4.5 tw:items-start ${OV_ENTER}`}
          style={{
            gridTemplateColumns: tab.fixes.length && tab.logs.length ? "minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1fr)",
            "--aa-step": 2,
          }}
        >
          <Fixes fixes={tab.fixes} />
          {tab.logs.length ? (
            <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
              {tab.logs.map((log) => (
                <LogFields key={log.stage} log={log} place={place} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <Passing checks={tab.passing} step={3} />
    </>
  );
}

/** The Stages tab of the API `place` names: every stage side by side. */
export function StagesTab({ place }: { place: TabPlace }) {
  const [readings, readAgain] = useReadings();
  const read = useTab<Tab>("stages", place, readings, false);
  return (
    <>
      <div class="aa-ag-bar tw:flex tw:justify-end">
        <ReadAgain reading={read.reading} onRead={readAgain} />
      </div>
      <TabState name={place.name} read={read} what="stages" />
      {read.data ? <Body tab={read.data} place={place} /> : null}
    </>
  );
}

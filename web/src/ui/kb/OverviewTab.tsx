/**
 * The Overview tab of a knowledge base's page, drawn from its Overview as data (GET
 * /api/bedrock_kb/kbs/<kb>/overview, server/kb_overview.py). It reads like the Lambda function page's Overview: the
 * verdict in one sentence with where to go next, its numbers in one strip, then the chart that tells its story (every
 * file as a square in its state's colour, a click opening that file; with no files to list, its syncs on a lane per
 * data source), then what to fix, numbered, beside the knowledge base at a glance (its syncs, how it's built, its
 * cost), and the checks it passed. The notebook's report is one click away (See it as a report).
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { KbOverview } from "../../api/kb";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { changedAgo, readAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import { kbVerdictLinks, waitingWords } from "../../lib/kbOverview";
import { BEDROCK_KB, kbActionRoute, kbPageForAction } from "../../lib/kbPages";
import { routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV, OV_ENTER, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { FilesPanel, SyncLanes, widthOf } from "./OverviewCharts";
import { OverviewSide } from "./OverviewSide";

function SetupLine({ page }: { page: KbOverview }) {
  const { setup, kb } = page;
  const tone = kb.status && kb.status !== "ACTIVE" ? "tw:text-bad" : "";
  return (
    <span class="aa-kbo-setup tw:text-muted tw:text-[.86rem]">
      <span class={tone}>{kb.status || "status unknown"}</span>
      {` · ${setup.kind} · ${setup.vector_store || "no vector store"} · ${page.sources.length} data source${page.sources.length === 1 ? "" : "s"}`}
    </span>
  );
}

function SearchableStat({ page }: { page: KbOverview }) {
  const { tally } = page;
  return (
    <Stat label="Searchable files" tone={tally.total && tally.current < tally.total ? "warn" : ""}>
      <dd>
        <Counted value={tally.current} format={whole} />
        <small>{`of ${whole(tally.total)}`}</small>
      </dd>
      <div class={METER} aria-hidden="true">
        <i class={METER_FILL} style={{ width: widthOf(tally.current, tally.total) }} />
      </div>
    </Stat>
  );
}

function lastSyncWords(page: KbOverview): { value: string; note: string; tone: string } {
  const newest = page.newest_sync;
  if (!newest?.started) return { value: "never", note: "", tone: page.sources.length ? "bad" : "" };
  const failed = newest.status === "FAILED";
  return { value: changedAgo(newest.started), note: failed ? "failed" : newest.data_source, tone: failed ? "bad" : "" };
}

function Strip({ page }: { page: KbOverview }) {
  const { tally } = page;
  const last = lastSyncWords(page);
  const hasFiles = tally.total > 0;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {hasFiles ? <SearchableStat page={page} /> : null}
      {hasFiles ? (
        <Stat label="Failed to index" tone={tally.failed ? "bad" : ""}>
          <dd>
            <Counted value={tally.failed} format={whole} />
          </dd>
        </Stat>
      ) : null}
      {hasFiles ? (
        <Stat label="Waiting for a sync" tone={tally.waiting ? "warn" : ""}>
          <dd>
            <Counted value={tally.waiting} format={whole} />
          </dd>
          <p class="aa-kbo-waiting-words tw:mt-1.5 tw:mb-0 tw:text-muted tw:text-[.78rem]">
            {waitingWords(page.counts)}
          </p>
        </Stat>
      ) : null}
      <Stat label="Last sync" tone={last.tone}>
        <dd>
          {last.value}
          {last.note ? <small>{last.note}</small> : null}
        </dd>
      </Stat>
      <Stat label="Cost a month">
        <dd>
          {page.monthly === null ? "—" : <Counted value={page.monthly} format={monthlyMoney} />}
          <small>{page.monthly === null ? (page.cost[0]?.how ?? "") : "estimate"}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function Unread({ page }: { page: KbOverview }) {
  const sections = Object.entries(page.errors);
  if (!sections.length) return null;
  const said = sections.map(([section, code]) => `${section} (${code})`).join(", ");
  return <p class={`${B_NOTE} aa-b-warn`}>{`Couldn't read ${said}, so the page says less about them.`}</p>;
}

function fixLabel(action: Action): string {
  return action.command === "syncs" ? "Open Syncs" : "Open Files";
}

function Body({ page, name, offered }: { page: KbOverview; name: string; offered: Set<string> }) {
  const hasFiles = page.tally.total > 0;
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={kbVerdictLinks(page, name)} />
      <Strip page={page} />
      <Unread page={page} />
      {hasFiles ? <FilesPanel page={page} name={name} /> : <SyncLanes page={page} />}
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_340px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="No problems found in its settings, syncs or files."
          pageFor={(action) => kbPageForAction(name, action)}
          labelFor={fixLabel}
          offered={offered}
        />
        <OverviewSide page={page} withSyncs={hasFiles} />
      </div>
    </>
  );
}

/** The Overview tab of knowledge base `name`'s page. */
export function OverviewTab({ service, name }: { service: Service; name: string }) {
  const [readings, setReadings] = useState(0);
  const base = `api/${BEDROCK_KB}/kbs/${encodeURIComponent(name)}/overview`;
  const read = useRead<KbOverview>(readings ? `${base}?refresh=true&n=${readings}` : base);
  const page = read.data;
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = kbActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  return (
    <ActionsContext.Provider value={actions}>
      <div class={`${OV} aa-kbo`}>
        <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:[&_a]:no-underline">
          {page ? <SetupLine page={page} /> : null}
          <span class="tw:ml-auto" />
          {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
          <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
            {read.reading ? (
              "Reading…"
            ) : (
              <>
                <Icon of={RotateCw} />
                Read again
              </>
            )}
          </button>
          <a class={GHOST} href={routeFor(BEDROCK_KB, "kb_info", { kb: name, run: "1" })}>
            See it as a report
          </a>
        </div>
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="bedrock_kb">
            Reading its settings, syncs, Bedrock's list of its files and the bucket beside it…
          </Waiting>
        ) : null}
        {page ? <Body page={page} name={name} offered={offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
